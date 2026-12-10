/*
 * PANEL DROP-IN — resources/scripts/components/server/ai-builder/AiBuilderContainer.tsx
 *
 * A thin React **16** container (the panel's React version). It does three jobs:
 *   1. asks the panel backend for a short-lived gateway session (JWT + gateway URL + mapped perms),
 *   2. loads the self-contained Victus Builder IIFE bundle (which carries its own React 18),
 *   3. mounts it into a host <div> and unmounts it on navigation away.
 *
 * It never touches the DeepSeek key. All build UI traffic goes to the gateway from inside the bundle;
 * this file only talks to the panel (`@/api/http`) for the session and the optional plugin install.
 *
 * Register the route in `resources/scripts/routers/routes.ts` (see routes.snippet.ts).
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import ServerContentBlock from '@/components/elements/ServerContentBlock';
import { ServerContext } from '@/state/server';
import { usePermissions } from '@/plugins/usePermissions';
import http from '@/api/http';
import pullFile from '@/api/server/files/pullFile';
import saveFileContents from '@/api/server/files/saveFileContents';
import Spinner from '@/components/elements/Spinner';
import { Button } from '@/components/elements/button/index';

interface BuilderSession {
    gatewayUrl: string;
    token: string;
    serverId: string;
    permissions: string[];
    username: string | null;
    userId: string | null;
    isRootAdmin: boolean;
    /** Where the self-contained UI bundle + stylesheet are served from. */
    uiBaseUrl: string;
}

interface InstallManifest {
    artifact: { url: string; directory: string; filename: string };
    config: { file: string; contents: string };
}

declare global {
    interface Window {
        __VICTUS_BUILDER__?: Record<string, unknown>;
        VictusBuilderUI?: {
            mount: (el: Element | string, options?: Record<string, unknown>) => void;
            unmount: (el: Element | string) => void;
            setToken: (token: string) => void;
        };
    }
}

let bundlePromise: Promise<void> | null = null;

/** Load the bundle + stylesheet exactly once per page (the script tag is cached by the browser). */
const loadRenderer = (uiBaseUrl: string): Promise<void> => {
    if (window.VictusBuilderUI) return Promise.resolve();
    if (bundlePromise) return bundlePromise;

    const base = uiBaseUrl.replace(/\/$/, '');
    bundlePromise = new Promise<void>((resolve, reject) => {
        const existing = document.querySelector<HTMLLinkElement>('link[data-victus-builder-style]');
        if (!existing) {
            const link = document.createElement('link');
            link.rel = 'stylesheet';
            link.href = `${base}/style.css`;
            link.dataset.victusBuilderStyle = 'true';
            document.head.appendChild(link);
        }
        const script = document.createElement('script');
        script.src = `${base}/victus-builder-ui.iife.js`;
        script.async = true;
        script.dataset.victusBuilderRuntime = 'true';
        script.onload = () => resolve();
        script.onerror = () => {
            bundlePromise = null;
            reject(new Error('Failed to load the Victus Builder UI bundle.'));
        };
        document.head.appendChild(script);
    });
    return bundlePromise;
};

const AiBuilderContainer = () => {
    const uuid = ServerContext.useStoreState((state) => state.server.data?.uuid);
    const hostRef = useRef<HTMLDivElement>(null);
    const [canCreate, canUpdate] = usePermissions(['file.create', 'file.update']);

    const [session, setSession] = useState<BuilderSession | null>(null);
    const [error, setError] = useState<string | null>(null);

    // --- session + bundle mount ------------------------------------------------
    useEffect(() => {
        if (!uuid) return;
        let cancelled = false;

        (async () => {
            try {
                const { data } = await http.get(`/api/client/servers/${uuid}/ai-builder/session`);
                if (cancelled) return;
                setSession(data as BuilderSession);
                await loadRenderer((data as BuilderSession).uiBaseUrl);
                if (cancelled || !hostRef.current) return;
                window.VictusBuilderUI?.mount(hostRef.current, {
                    gatewayUrl: data.gatewayUrl,
                    token: data.token,
                    serverId: data.serverId,
                    permissions: data.permissions,
                    username: data.username,
                    userId: data.userId,
                    isRootAdmin: data.isRootAdmin,
                });
            } catch (err) {
                if (!cancelled) setError(err instanceof Error ? err.message : 'Could not start the AI Builder.');
            }
        })();

        const host = hostRef.current;
        return () => {
            cancelled = true;
            if (host) window.VictusBuilderUI?.unmount(host);
        };
    }, [uuid]);

    // --- optional one-click plugin install / update -----------------------------
    const install = useCallback(async () => {
        if (!uuid) return;
        const { data } = await http.post<InstallManifest>(`/api/client/servers/${uuid}/ai-builder/install`);
        await pullFile(uuid, data.artifact.directory, data.artifact.url, data.artifact.filename);
        await saveFileContents(uuid, data.config.file, data.config.contents);
    }, [uuid]);

    return (
        <ServerContentBlock title='AI Builder'>
            <div className='mb-4 flex items-center justify-between gap-4'>
                <p className='text-sm text-neutral-400'>
                    Describe a build in plain language and watch it plan, preview and place itself in the world.
                </p>
                {(canCreate || canUpdate) && (
                    <Button.Text size={Button.Sizes.Small} onClick={() => void install()} className='shrink-0'>
                        Install / update plugin
                    </Button.Text>
                )}
            </div>

            {error ? (
                <div className='rounded-xl border border-red-500/40 bg-red-500/10 p-4 text-sm text-red-300'>{error}</div>
            ) : (
                <div className='relative'>
                    {!session && (
                        <div className='flex items-center gap-2 p-6 text-sm text-neutral-400'>
                            <Spinner size='small' /> Starting the AI Builder…
                        </div>
                    )}
                    {/* The bundle owns everything inside this host element. */}
                    <div id='victus-builder-root' ref={hostRef} className='min-h-[70vh]' />
                </div>
            )}
        </ServerContentBlock>
    );
};

export default AiBuilderContainer;
