-- Reverse 0380. ORDER: roll the frontend back first; the newer build calls the function.
DROP FUNCTION IF EXISTS cad_models_sent(uuid[]);
