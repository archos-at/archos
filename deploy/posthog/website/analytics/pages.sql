-- Tile 2, "Seiten": pages by visitors in 30 days, with how far people scrolled on leaving.
SELECT
    JSONExtractString(properties, '$pathname') AS `Seite`,
    uniqIf(distinct_id, event = '$pageview') AS `Besucher`,
    countIf(event = '$pageview') AS `Aufrufe`,
    round(avgIf(JSONExtractFloat(properties, '$prev_pageview_max_content_percentage'), event = '$pageleave') * 100) AS `Gescrollt (Prozent)`
FROM website_events
WHERE event IN ('$pageview', '$pageleave') AND timestamp > now() - INTERVAL 30 DAY
GROUP BY `Seite`
HAVING `Besucher` > 0
ORDER BY `Besucher` DESC
LIMIT 200
