-- Reverse 0377. ORDER: roll the frontend back first; the newer builds read the
-- agreed state of every topic page they show.
--
-- LOSSY: every agreed state, confirmation and revocation of a topic is deleted.
-- Nothing else keeps them; the mails and the topics are untouched.
DROP TABLE IF EXISTS "topic_agreements";
