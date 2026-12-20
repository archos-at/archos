-- Reverse 0300. ORDER: roll the frontend back first; the newer builds read and
-- write meetings and minutes.
--
-- LOSSY: every meeting, who was present, what it recorded and every saved
-- minutes are deleted. What a recording set on an item (its assignee and due
-- day, or its closing) stays on the item.
DROP TABLE IF EXISTS "review_minutes";
DROP TABLE IF EXISTS "review_meeting_records";
DROP TABLE IF EXISTS "review_meeting_people";
DROP TABLE IF EXISTS "review_meetings";
