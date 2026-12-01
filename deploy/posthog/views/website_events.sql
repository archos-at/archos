-- The marketing website's production events: pageviews, clicks, videos, forms and
-- the server's `website_enquiry`. Visitors are anonymous; the team's own visits are
-- in it unless the visitor is in the internal cohort (the cookie is shared with the app).
SELECT *
FROM prod_events AS p
WHERE p.surface = 'website'
