-- Tile 6, "Weg zur Demo": how far sessions that saw the home page get, per device, 30 days. Sessions that went on
-- to sign in are left out: they came for the app.
SELECT device AS `Gerät`, count() AS `Startseite gesehen`, countIf(scrolled) AS `Gescrollt (ab 25 Prozent)`,
       countIf(clicked) AS `Demo geklickt`, countIf(reached) AS `Demo-Seite erreicht`, countIf(sent) AS `Formular gesendet`
FROM (
    SELECT session_id,
           any(JSONExtractString(properties, '$device_type')) AS device,
           countIf(event = '$pageview' AND JSONExtractString(properties, '$pathname') IN ('/', '/en/', '/en')) > 0 AS home,
           countIf(event = '$pageleave' AND JSONExtractString(properties, '$pathname') IN ('/', '/en/', '/en')
                   AND JSONExtractFloat(properties, '$prev_pageview_max_scroll_percentage') >= 0.25) > 0 AS scrolled,
           countIf(event = '$autocapture' AND JSONExtractString(properties, 'cta-label') = 'demo') > 0 AS clicked,
           countIf(event = '$autocapture' AND JSONExtractString(properties, 'cta-label') IN ('login', 'open_app')) > 0 AS signs_in,
           countIf(event = '$pageview' AND JSONExtractString(properties, '$pathname') IN ('/demo/', '/en/demo/')) > 0 AS reached,
           countIf(event = 'form_submitted' AND JSONExtractString(properties, 'form') = 'demo') > 0 AS sent
    FROM website_events
    WHERE timestamp > now() - INTERVAL 30 DAY
    GROUP BY session_id
)
WHERE home AND NOT signs_in
GROUP BY `Gerät`
ORDER BY `Startseite gesehen` DESC
LIMIT 10
