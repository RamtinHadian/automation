/** The name of a menu or sub-menu: the one the administrator chose in the console (settings ← نام منوها), else the built-in one. Keys: «crm.customers», «files.minutes» … */
export const labelFor = (settings: { menuLabels?: Record<string, string> } | null | undefined, key: string, def: string): string => (key && settings?.menuLabels?.[key]?.trim()) || def;
