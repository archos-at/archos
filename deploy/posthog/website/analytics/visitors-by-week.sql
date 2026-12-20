-- Tile 1, "Besucher pro Woche": visitors, sessions and pageviews of the website, 12 weeks.
SELECT
    toStartOfWeek(timestamp, 1) AS `Woche`,
    uniq(distinct_id) AS `Besucher`,
    uniq(session_id) AS `Sitzungen`,
    count() AS `Seitenaufrufe`
FROM website_events
WHERE event = '$pageview' AND timestamp > toStartOfWeek(now(), 1) - INTERVAL 12 WEEK
GROUP BY `Woche`
ORDER BY `Woche`
LIMIT 100
