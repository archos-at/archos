from __future__ import annotations

PRUNE_LUA = """
local function prune(pool)
  redis.call('ZREMRANGEBYSCORE', pool, '-inf', now - lease)
  redis.call('ZREMRANGEBYSCORE', pool, '(' .. (now + lease), '+inf')
end
"""

ACQUIRE_LUA = (
    """
local key = KEYS[1]
local now = tonumber(ARGV[1])
local lease = tonumber(ARGV[2])
local limit = tonumber(ARGV[3])
local member = ARGV[4]
"""
    + PRUNE_LUA
    + """
prune(key)
if redis.call('ZCARD', key) >= limit then
  return 0
end
redis.call('ZADD', key, now, member)
redis.call('EXPIRE', key, lease)
return 1
"""
)

RELEASE_LUA = "return redis.call('ZREM', KEYS[1], ARGV[1])"

RENEW_LUA = """
local key = KEYS[1]
local now = tonumber(ARGV[1])
local lease = tonumber(ARGV[2])
local member = ARGV[3]

if not redis.call('ZSCORE', key, member) then
  return 0
end
redis.call('ZADD', key, now, member)
redis.call('EXPIRE', key, lease)
return 1
"""


RANKED_ADMISSION_LUA = (
    """
local key = KEYS[1]
local seen = KEYS[2]
local blocked = KEYS[3]
local blocked_on = KEYS[4]
local scoped_key = KEYS[5 + classes]
"""
    + PRUNE_LUA
    + """
prune(key)
if scoped == 1 then prune(scoped_key) end
local gone = redis.call('ZRANGEBYSCORE', seen, '-inf', now - ticket_ttl)
for _, waiter in ipairs(gone) do
  redis.call('ZREM', seen, waiter)
  redis.call('ZREM', blocked, waiter)
  redis.call('HDEL', blocked_on, waiter)
  for i = 1, classes do
    redis.call('ZREM', KEYS[4 + i], waiter)
  end
end
redis.call('ZADD', KEYS[4 + rank], 'NX', now, member)
redis.call('ZADD', seen, now, member)
local inflight = redis.call('ZCARD', key)
local scoped_inflight = 0
if scoped == 1 then scoped_inflight = redis.call('ZCARD', scoped_key) end

local function keep_alive()
  redis.call('EXPIRE', seen, ticket_ttl * 4)
  redis.call('EXPIRE', blocked, ticket_ttl * 4)
  redis.call('EXPIRE', blocked_on, ticket_ttl * 4)
  for i = 1, classes do
    redis.call('EXPIRE', KEYS[4 + i], ticket_ttl * 4)
  end
end

if scoped == 1 and scoped_inflight >= scoped_limit then
  redis.call('ZADD', blocked, now, member)
  redis.call('HSET', blocked_on, member, model)
  keep_alive()
  return {0, limit, inflight, scoped_limit, scoped_inflight}
end
redis.call('ZREM', blocked, member)
redis.call('HDEL', blocked_on, member)

local function head_of(class_index)
  local set = KEYS[4 + class_index]
  local start = 0
  while true do
    local ids = redis.call('ZRANGE', set, start, start + 31)
    if #ids == 0 then return nil end
    for _, id in ipairs(ids) do
      local since = redis.call('ZSCORE', blocked, id)
      local fresh = since and tonumber(since) >= now - ticket_ttl
      if not fresh or redis.call('HGET', blocked_on, id) == model then
        return id
      end
    end
    start = start + 32
  end
end
local first = true
for i = 1, rank - 1 do
  if head_of(i) then first = false end
end
if first and head_of(rank) == member and inflight < limit then
  redis.call('ZREM', KEYS[4 + rank], member)
  redis.call('ZREM', seen, member)
  redis.call('ZADD', key, now, member)
  redis.call('EXPIRE', key, lease)
  if scoped == 1 then
    redis.call('ZADD', scoped_key, now, member)
    redis.call('EXPIRE', scoped_key, lease)
  end
  return {1, limit, inflight + 1, scoped_limit, scoped_inflight + 1}
end
keep_alive()
return {0, limit, inflight, scoped_limit, scoped_inflight}
"""
)

WITHDRAW_LUA = """
local removed = 0
for i = 1, #KEYS do
  if redis.call('TYPE', KEYS[i]).ok == 'hash' then
    removed = removed + redis.call('HDEL', KEYS[i], ARGV[1])
  else
    removed = removed + redis.call('ZREM', KEYS[i], ARGV[1])
  end
end
return removed
"""
