CREATE TABLE files.spent (
    id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    org           text NOT NULL,
    document      uuid NOT NULL,
    role          text NOT NULL,
    requested     text NOT NULL,
    model         text NOT NULL,
    generation    text NOT NULL,
    input_tokens  bigint NOT NULL,
    cached_tokens bigint NOT NULL,
    output_tokens bigint NOT NULL,
    cost_usd      double precision,
    own_key       boolean NOT NULL,
    spent_at      timestamptz NOT NULL DEFAULT now()
);
