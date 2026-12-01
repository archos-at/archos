-- Tile 6, "Was der Agent tut": the in-product agent's tool calls by feature, 30 days. The office is the trace's org: tag.
SELECT
    coalesce(c.label, 'nicht zugeordnet') AS `Funktion`,
    t.tool AS `Werkzeug`,
    count() AS `Aufrufe`,
    uniq(t.langfuse_user_id) AS `Personen`,
    uniq(t.trace_id) AS `Antworten`
FROM agent_tool_events AS t
LEFT JOIN feature_catalog AS c ON c.feature = t.feature
WHERE t.timestamp > now() - INTERVAL 30 DAY
GROUP BY `Funktion`, `Werkzeug`
ORDER BY `Aufrufe` DESC
LIMIT 5000
