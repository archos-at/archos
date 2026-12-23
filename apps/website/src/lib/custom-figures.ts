export const CUSTOM_FIGURE_IDS = ['three-houses-plan', 'three-houses-decisions', 'three-houses-findings'] as const;
export type CustomFigureId = (typeof CUSTOM_FIGURE_IDS)[number];

export const customFigureId = (value: unknown): CustomFigureId | undefined => CUSTOM_FIGURE_IDS.find((id) => id === value);
