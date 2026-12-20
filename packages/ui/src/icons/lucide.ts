/** Thin re-export so apps/packages/features never import generated icon files directly. */
export { Eye, EyeOff, Github, Info, Mail, Pencil } from '@repo/forms/icons/lucide';
// Aliased: bare `Menu` is the lucide hamburger. Tamagui Menu / create-menu
// are unused leftovers and are not house barrel names. Package
// root re-exports this as `Menu` after the curated tamagui surface.
export { Menu as MenuIcon } from '@repo/forms/icons/lucide';
