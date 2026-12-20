-- Tile 3, "Quellen": where visitors came from (referring domain, else UTM source), with enquiries started, 30 days.
SELECT
    coalesce(nullIf(JSONExtractString(properties, '$initial_referring_domain'), ''),
             nullIf(JSONExtractString(properties, 'utm_source'), ''), 'direkt') AS `Quelle`,
    uniqIf(distinct_id, event = '$pageview') AS `Besucher`,
    uniqIf(distinct_id, event = 'form_submitted') AS `Formular gesendet`
FROM website_events
WHERE event IN ('$pageview', 'form_submitted') AND timestamp > now() - INTERVAL 30 DAY
GROUP BY `Quelle`
ORDER BY `Besucher` DESC
LIMIT 200
