-- Reads `events` only. PostHog refuses a query that joins `events` with
-- `posthog.metrics` ("Cannot query tables from different clusters"), errors the
-- alert and switches it off: that happened on 2026-11-14. Metric rules live in
-- infrastructure-incidents.sql, an alert of their own.
SELECT
    if(countIf(b > 0) = 0, 'Keine Regel verletzt', arrayStringConcat(groupArrayIf(r, b > 0), ' | ')) AS rule,
    toFloat(countIf(b > 0)) AS breach
FROM (SELECT rule AS r, breach AS b FROM (
SELECT
    concat('[Credits] Provider lehnt Aufrufe wegen fehlender Credits ab (HTTP 402), ', toString(count()), 'x in 1 h: ', arrayStringConcat(groupUniqArray(toString(properties.service)), ', ')) AS rule,
    toFloat(count()) AS breach
FROM events
-- 402 only as a status: a bare '402' also matched a project id in a failed database query (2026-12-14).
WHERE event = '$exception' AND timestamp > now() - INTERVAL 1 HOUR AND timestamp <= now()
    AND coalesce(toString(properties.app_host), '') NOT IN ('app.dev.piloti.at', 'app.dev.archos.tech')
    AND (match(toString(properties.$exception_values), '(?i)(code|status|http)[^0-9a-z]{1,5}402[^0-9a-z]') OR toString(properties.$exception_values) ILIKE '%insufficient credits%' OR toString(properties.$exception_values) ILIKE '%available credits%')
UNION ALL
SELECT
    concat('[Mandant] MissingTenantContextError ', toString(count()), 'x in 1 h') AS rule,
    toFloat(count()) AS breach
FROM events
WHERE event = '$exception' AND timestamp > now() - INTERVAL 1 HOUR AND timestamp <= now()
    AND toString(properties.$exception_types) ILIKE '%MissingTenantContextError%'
UNION ALL
SELECT
    concat('[Ingest] ', toString(countIf(toString(properties.status) = 'failed' AND coalesce(toString(properties.error_reason), '') != 'allowance_spent')), ' von ', toString(count()), ' Ingest-Läufen in 1 h fehlgeschlagen') AS rule,
    toFloat(if(countIf(toString(properties.status) = 'failed' AND coalesce(toString(properties.error_reason), '') != 'allowance_spent') > 20 OR (count() >= 20 AND countIf(toString(properties.status) = 'failed' AND coalesce(toString(properties.error_reason), '') != 'allowance_spent') > 0.1 * count()), countIf(toString(properties.status) = 'failed' AND coalesce(toString(properties.error_reason), '') != 'allowance_spent'), 0)) AS breach
FROM events
WHERE event = 'document_ingest_finished' AND timestamp > now() - INTERVAL 1 HOUR AND timestamp <= now()
    AND coalesce(toString(properties.app_host), '') NOT IN ('app.dev.piloti.at', 'app.dev.archos.tech')
UNION ALL
SELECT
    concat('[Ingest] Läufe, die länger als 60 min dauerten (in 1 h beendet): ', toString(count())) AS rule,
    toFloat(count()) AS breach
FROM events
WHERE event = 'document_ingest_finished' AND timestamp > now() - INTERVAL 1 HOUR AND timestamp <= now()
    AND coalesce(toString(properties.app_host), '') NOT IN ('app.dev.piloti.at', 'app.dev.archos.tech')
    AND toFloat(properties.duration_ms) > 3600000
UNION ALL
SELECT
    concat('[Ingest] Grund ', reason, ': ', toString(documents), ' verschiedene Dokumente in 1 h fehlgeschlagen (von ', toString(runs), ' Ingest-Läufen)') AS rule,
    toFloat(documents) AS breach
FROM (
    SELECT
        toString(properties.error_reason) AS reason,
        uniqExact(toString(properties.document_id)) AS documents,
        (
            SELECT count() FROM events
            WHERE event = 'document_ingest_finished' AND timestamp > now() - INTERVAL 1 HOUR AND timestamp <= now()
                AND coalesce(toString(properties.app_host), '') NOT IN ('app.dev.piloti.at', 'app.dev.archos.tech')
        ) AS runs
    FROM events
    WHERE event = 'document_ingest_finished' AND timestamp > now() - INTERVAL 1 HOUR AND timestamp <= now()
        AND coalesce(toString(properties.app_host), '') NOT IN ('app.dev.piloti.at', 'app.dev.archos.tech')
        AND toString(properties.status) = 'failed'
        AND toString(properties.error_reason) NOT IN ('encrypted', 'unreadable', 'unsupported', 'allowance_spent', 'bytes_missing')
    GROUP BY reason
    HAVING documents >= 3
)
UNION ALL
SELECT
    concat('[Ingest] bytes_missing: ', toString(uniqExact(toString(properties.document_id))), ' Dokumente in 1 h, deren gespeicherte Datei fehlt (gefunden von ', arrayStringConcat(groupUniqArray(coalesce(toString(properties.settled_by), '?')), ', '), ')') AS rule,
    toFloat(uniqExact(toString(properties.document_id))) AS breach
FROM events
WHERE event = 'document_ingest_finished' AND timestamp > now() - INTERVAL 1 HOUR AND timestamp <= now()
    AND coalesce(toString(properties.app_host), '') NOT IN ('app.dev.piloti.at', 'app.dev.archos.tech')
    AND toString(properties.status) = 'failed' AND toString(properties.error_reason) = 'bytes_missing'
UNION ALL
SELECT
    concat('[Budget] Büro gesperrt (budget_blocked in 1 h): ', arrayStringConcat(groupUniqArray(coalesce(toString(properties.organization_name), toString(properties.organization_id))), ', ')) AS rule,
    toFloat(count()) AS breach
FROM events
WHERE event = 'budget_blocked' AND timestamp > now() - INTERVAL 1 HOUR AND timestamp <= now()
    AND coalesce(toString(properties.app_host), '') NOT IN ('app.dev.piloti.at', 'app.dev.archos.tech')
UNION ALL
SELECT
    concat('[Schlüssel] OpenRouter-Schlüssel eines Büros fehlt oder ist gesperrt (1 h): ', arrayStringConcat(groupUniqArray(concat(toString(properties.organization_id), ' ', toString(properties.problem))), ', ')) AS rule,
    toFloat(count()) AS breach
FROM events
WHERE event = 'office_model_key_problem' AND timestamp > now() - INTERVAL 1 HOUR AND timestamp <= now()
    AND coalesce(toString(properties.app_host), '') NOT IN ('app.dev.piloti.at', 'app.dev.archos.tech')
UNION ALL
SELECT
    concat('[Credits] Guthaben bei OpenRouter nur noch ', toString(round(balance, 2)), ' USD') AS rule,
    toFloat(if(readings > 0 AND balance < 20, 1, 0)) AS breach
FROM (
    SELECT argMax(toFloat(properties.balance_usd), timestamp) AS balance, count() AS readings
    FROM events
    WHERE event = 'model_balance_snapshot' AND timestamp > now() - INTERVAL 1 HOUR AND timestamp <= now()
        AND coalesce(toString(properties.app_host), '') NOT IN ('app.dev.piloti.at', 'app.dev.archos.tech')
) AS account
UNION ALL
SELECT
    concat('[Schlüssel] Seit 2 h nichts von OpenRouter gelesen: ', arrayStringConcat(groupArray(missing), ', ')) AS rule,
    toFloat(count()) AS breach
FROM (
    SELECT if(event = 'model_balance_snapshot', 'Guthaben', 'Büroschlüssel') AS missing, max(timestamp) AS latest
    FROM events
    WHERE event IN ('model_balance_snapshot', 'office_model_keys_checked') AND timestamp > now() - INTERVAL 30 DAY AND timestamp <= now()
        AND coalesce(toString(properties.app_host), '') NOT IN ('app.dev.piloti.at', 'app.dev.archos.tech')
    GROUP BY event
    HAVING latest < now() - INTERVAL 2 HOUR
) AS silent
UNION ALL
SELECT
    concat('[Kosten] OpenRouter und unser Verbrauchsbuch weichen in 24 h ab: ', arrayStringConcat(groupArrayIf(concat(org, ' (', toString(round(openrouter, 2)), ' zu ', toString(round(ledger, 2)), ' USD)'), apart), ', ')) AS rule,
    toFloat(countIf(apart)) AS breach
FROM (
    SELECT org, openrouter, ledger, abs(openrouter - ledger) > greatest(1, 0.1 * openrouter) AS apart
    FROM (
        SELECT toString(properties.organization_id) AS org,
            argMax(toFloat(properties.openrouter_usd), timestamp) - argMin(toFloat(properties.openrouter_usd), timestamp) AS openrouter,
            argMax(toFloat(properties.ledger_usd), timestamp) - argMin(toFloat(properties.ledger_usd), timestamp) AS ledger
        FROM events
        WHERE event = 'office_model_key_snapshot' AND timestamp > now() - INTERVAL 1 DAY AND timestamp <= now()
            AND toYYYYMM(toTimeZone(timestamp, 'UTC')) = toYYYYMM(toTimeZone(now(), 'UTC'))
            AND coalesce(toString(properties.app_host), '') NOT IN ('app.dev.piloti.at', 'app.dev.archos.tech')
        GROUP BY org
    ) AS grown
) AS compared
UNION ALL
SELECT
    concat('[Budget] Büro über 80 Prozent des Tagesbudgets: ', arrayStringConcat(groupArrayIf(concat(name, ' (', toString(round(pct)), ' Prozent)'), pct >= 80), ', ')) AS rule,
    toFloat(countIf(pct >= 80)) AS breach
FROM (
    SELECT toString(properties.organization_id) AS org,
        argMax(toString(properties.organization_name), timestamp) AS name,
        argMax(if(toFloat(properties.daily_limit) > 0, toFloat(properties.day_amount) / toFloat(properties.daily_limit) * 100, 0), timestamp) AS pct
    FROM events
    WHERE event = 'organization_budget_snapshot' AND properties.app_host IN ('app.piloti.at', 'app.archos.tech')
        AND timestamp > now() - INTERVAL 3 HOUR AND timestamp <= now()
    GROUP BY org
)
UNION ALL
SELECT
    concat('[Antworten] ', toString(sent - answered), ' von ', toString(sent), ' Chatfragen (vor 30 bis 90 min gestellt) ohne Antwort') AS rule,
    toFloat(if(sent - answered > 2, sent - answered, 0)) AS breach
FROM (
    -- Questions typed in a browser against the turns the chat host ended for the browser's door: answer_finished
    -- is sent whether or not a page watched. A browser event names its deployment in $host, a server event in app_host.
    SELECT
        countIf(event = 'chat_message_sent' AND timestamp <= now() - INTERVAL 30 MINUTE) AS sent,
        countIf(event = 'answer_finished') AS answered
    FROM events
    WHERE event IN ('chat_message_sent', 'answer_finished')
        AND timestamp > now() - INTERVAL 90 MINUTE AND timestamp <= now()
        AND (
            (event = 'chat_message_sent' AND properties.$host IN ('app.piloti.at', 'app.archos.tech'))
            OR (event = 'answer_finished' AND toString(properties.door) = 'chat'
                AND properties.app_host IN ('app.piloti.at', 'app.archos.tech'))
        )
)
UNION ALL
SELECT
    concat('[Projekt-E-Mail] ', host, ': ', toString(n), ' Zustellungen in 1 h von uns abgewiesen (', arrayStringConcat(causes, '; '), ')') AS rule,
    toFloat(n) AS breach
FROM (
    -- The threshold counts per host; the causes (reason, step, error) are only the text.
    SELECT
        coalesce(toString(properties.app_host), '?') AS host,
        count() AS n,
        groupUniqArray(10)(concat(coalesce(toString(properties.reason), '?'), ', Schritt ', coalesce(toString(properties.stage), '?'), ', ', coalesce(toString(properties.error), '-'))) AS causes
    FROM events
    WHERE event = 'inbound_mail_refused' AND timestamp > now() - INTERVAL 1 HOUR AND timestamp <= now()
        AND toString(properties.reason) NOT IN ('unknown_address', 'switched_off', 'too_large')
    GROUP BY host
    HAVING n >= 3
)
UNION ALL
SELECT
    concat('[Projekt-E-Mail] ', refused.host, ': seit über 6 h nur abgewiesen (erste Abweisung vor ', toString(dateDiff('hour', refused.first, now())), ' h), keine Zustellung angenommen') AS rule,
    toFloat(1) AS breach
FROM (
    -- The first refusal at least 6 h old and one in the last hour: six hours of failure shown, not assumed from the window.
    SELECT coalesce(toString(properties.app_host), '?') AS host, min(timestamp) AS first, max(timestamp) AS last
    FROM events
    WHERE event = 'inbound_mail_refused' AND timestamp > now() - INTERVAL 7 HOUR AND timestamp <= now()
        AND toString(properties.reason) NOT IN ('unknown_address', 'switched_off', 'too_large')
    GROUP BY host
    HAVING first <= now() - INTERVAL 6 HOUR AND last > now() - INTERVAL 1 HOUR
) AS refused
LEFT ANTI JOIN (
    SELECT coalesce(toString(properties.app_host), '?') AS host
    FROM events
    WHERE event IN ('inbound_mail_received', 'inbound_mail_dropped') AND timestamp > now() - INTERVAL 6 HOUR AND timestamp <= now()
    GROUP BY host
) AS took ON refused.host = took.host
UNION ALL
SELECT
    concat('[Projekt-E-Mail] ', host, ': ', reason, ' ', toString(n), 'x in 1 h abgewiesen (Schritt ', arrayStringConcat(stages, ', '), ')') AS rule,
    toFloat(n) AS breach
FROM (
    -- One is enough: only a broken Worker, key, store or database refuses for these, or an address at its byte cap.
    SELECT coalesce(toString(properties.app_host), '?') AS host, toString(properties.reason) AS reason, count() AS n,
        groupUniqArray(5)(coalesce(toString(properties.stage), '?')) AS stages
    FROM events
    WHERE event = 'inbound_mail_refused' AND timestamp > now() - INTERVAL 1 HOUR AND timestamp <= now()
        AND toString(properties.reason) IN ('misconfigured', 'body_truncated', 'body_overlong', 'bad_digest', 'cap_reached')
    GROUP BY host, reason
)
UNION ALL
SELECT
    concat('[Projekt-E-Mail] ', host, ': seit ', toString(dateDiff('hour', last, now())), ' h keine Mail angenommen, längste Pause in 30 Tagen: ', toString(round(longest / 3600)), ' h') AS rule,
    toFloat(1) AS breach
FROM (
    -- No refusal rule sees a Worker or route that never calls, only silence does. Silence is measured against the
    -- host's own longest pause: production takes mail on one or two days a week, and a fixed 24 h fired on
    -- 2026-12-15 and 2026-12-24 after one ordinary quiet day.
    SELECT coalesce(toString(properties.app_host), '?') AS host, uniqExact(toDate(timestamp)) AS days, max(timestamp) AS last,
        arrayMax(arrayDifference(arraySort(groupArray(toUnixTimestamp(timestamp))))) AS longest
    FROM events
    WHERE event IN ('inbound_mail_received', 'inbound_mail_dropped') AND timestamp > now() - INTERVAL 30 DAY AND timestamp <= now()
    GROUP BY host
    HAVING days >= 3 AND dateDiff('second', last, now()) > greatest(86400, 2 * longest)
)
))
