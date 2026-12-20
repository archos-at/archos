-- Tile 4, "Anfragen": counts, not rates (too few for rates): visitors on the demo and contact pages,
-- forms sent from the browser, and enquiries the server mailed (website_enquiry has no person or session).
SELECT `Schritt`, `Anzahl` FROM (
    SELECT 1 AS o, 'Besucher auf /demo/' AS `Schritt`,
           uniqIf(distinct_id, event = '$pageview' AND JSONExtractString(properties, '$pathname') LIKE '/demo%') AS `Anzahl`
    FROM website_events WHERE timestamp > now() - INTERVAL 30 DAY
    UNION ALL
    SELECT 2, 'Besucher auf /kontakt/',
           uniqIf(distinct_id, event = '$pageview' AND JSONExtractString(properties, '$pathname') LIKE '/kontakt%')
    FROM website_events WHERE timestamp > now() - INTERVAL 30 DAY
    UNION ALL
    SELECT 3, 'Demo-Formular gesendet', countIf(event = 'form_submitted' AND JSONExtractString(properties, 'form') = 'demo')
    FROM website_events WHERE timestamp > now() - INTERVAL 30 DAY
    UNION ALL
    SELECT 4, 'Kontaktformular gesendet', countIf(event = 'form_submitted' AND JSONExtractString(properties, 'form') = 'contact')
    FROM website_events WHERE timestamp > now() - INTERVAL 30 DAY
    UNION ALL
    SELECT 5, 'Anfrage zugestellt', countIf(event = 'website_enquiry' AND JSONExtractString(properties, 'outcome') = 'sent')
    FROM website_events WHERE timestamp > now() - INTERVAL 30 DAY
    UNION ALL
    SELECT 6, 'Anfrage nicht zugestellt', countIf(event = 'website_enquiry' AND JSONExtractString(properties, 'outcome') = 'send_failed')
    FROM website_events WHERE timestamp > now() - INTERVAL 30 DAY
)
ORDER BY o
LIMIT 10
