-- Reverse 0415. ORDER: roll the frontend back first. The keys stay alive at OpenRouter: delete those named `office org_...` there.
DROP TABLE IF EXISTS "office_model_keys";
