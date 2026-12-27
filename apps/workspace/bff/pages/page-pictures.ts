const PICTURE_TYPES: readonly string[] = ['image/png', 'image/jpeg', 'image/webp', 'image/gif']

export const isPictureType = (contentType: string): boolean => PICTURE_TYPES.includes(contentType)
