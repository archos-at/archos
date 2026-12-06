-- Tile 5, "Klicks": which links visitors follow, and videos played, 30 days.
SELECT `Ziel`, `Klicks`, `Besucher` FROM (
    SELECT coalesce(nullIf(extract(elements_chain, 'attr__href="([^"]+)"'), ''), '(ohne Link)') AS `Ziel`,
           count() AS `Klicks`, uniq(distinct_id) AS `Besucher`
    FROM website_events
    WHERE event = '$autocapture' AND timestamp > now() - INTERVAL 30 DAY
    GROUP BY `Ziel`
    UNION ALL
    SELECT 'Video abgespielt', count(), uniq(distinct_id)
    FROM website_events
    WHERE event = 'video_played' AND timestamp > now() - INTERVAL 30 DAY
)
ORDER BY `Besucher` DESC
LIMIT 100
