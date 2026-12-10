// ─────────────────────────────────────────────────────────────────────────────
// PANEL PATCH — resources/scripts/routers/routes.ts
//
// Three edits. (1) add the container import with the other `@/components/server/...`
// imports near the top of the file; (2) add `MagicWand01Icon` to the existing
// `@hugeicons/core-free-icons` import block; (3) append the entry below to the
// `server: [ ... ]` array (position only affects sidebar order). No router-file
// edits are needed: `ServerRouter.tsx` renders every entry through `<PermissionRoute>`.
//
// `featureId: 'ai-builder'` gates the tab via PanelExtensionService — see
// PanelExtensionService.patch.md and extensions-id.patch.md.
// ─────────────────────────────────────────────────────────────────────────────

// (1) container import — with the other server container imports:
import AiBuilderContainer from '@/components/server/ai-builder/AiBuilderContainer';

// (2) add to the @hugeicons/core-free-icons import block (it already imports many icons):
import { MagicWand01Icon } from '@hugeicons/core-free-icons';

// (3) entry — append to the `server` array in the exported default object:
export const serverTabEntry = {
    path: '/ai-builder',
    // Read access maps to the builder `view` permission (see PermissionMapping.md).
    permission: 'file.read',
    name: 'AI Builder',
    component: AiBuilderContainer,
    icon: MagicWand01Icon,
    featureId: 'ai-builder' as const,
    category: 'Automation & AI' as const,
};
