-- The marketing website's production events: pageviews, clicks, videos, forms and
-- the server's `website_enquiry`. Visitors are anonymous, and the team's own visits are in it:
-- only the project's test-account filter leaves out the internal cohort, in insights that apply it.
SELECT *
FROM prod_events AS p
WHERE p.surface = 'website'
