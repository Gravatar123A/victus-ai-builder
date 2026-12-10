/*
 * Victus AI Builder — panel integration.
 *
 * A thin React **16** container (the panel's React version). It does three jobs:
 *   1. asks the panel backend for a short-lived gateway session (JWT + gateway URL + mapped perms),
 *   2. loads the self-contained Victus Builder IIFE bundle (which carries its own React 18),
 *   3. mounts it in an isolated frame inside AI Developer.
 *
 * It never touches the DeepSeek key. All build UI traffic goes to the gateway from inside the bundle;
 * this file only talks to the panel (`@/api/http`) for the session and the optional plugin install.
 *
 * The legacy `/ai-builder` route redirects to the AI Developer workspace.
 */

import React, { useCallback, useEffect, useState } from 'react';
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

/** Render in a separate document so Builder's Tailwind reset and theme cannot alter the panel. */
const mountRenderer = async (frame: HTMLIFrameElement, session: BuilderSession): Promise<void> => {
    const target = frame.contentWindow;
    const doc = frame.contentDocument;
    if (!target || !doc || doc.querySelector('script[data-victus-builder-runtime]')) return;
    const base = session.uiBaseUrl.replace(/\/$/, '');
    target.__VICTUS_BUILDER__ = { ...session };
    const link = doc.createElement('link');
    link.rel = 'stylesheet';
    link.href = `${base}/style.css`;
    doc.head.appendChild(link);
    await new Promise<void>((resolve, reject) => {
        const script = doc.createElement('script');
        script.src = `${base}/victus-builder-ui.iife.js`;
        script.dataset.victusBuilderRuntime = 'true';
        script.onload = () => {
            if (!target.VictusBuilderUI) {
                reject(new Error('The AI Builder renderer did not initialize.'));
                return;
            }
            target.VictusBuilderUI.mount(doc.getElementById('victus-builder-root')!, { ...session });
            resolve();
        };
        script.onerror = () => reject(new Error('Failed to load the AI Builder UI.'));
        doc.body.appendChild(script);
    });
};

const AiBuilderContainer = ({ embedded = false }: { embedded?: boolean }) => {
    const uuid = ServerContext.useStoreState((state) => state.server.data?.uuid);
    const [canCreate, canUpdate] = usePermissions(['file.create', 'file.update']);

    const [session, setSession] = useState<BuilderSession | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [installing, setInstalling] = useState(false);
    const [installMessage, setInstallMessage] = useState<string | null>(null);

    // --- short-lived session --------------------------------------------------
    useEffect(() => {
        if (!uuid) return;
        let cancelled = false;

        (async () => {
            try {
                const { data } = await http.get(`/api/client/servers/${uuid}/ai-builder/session`);
                if (cancelled) return;
                setSession(data as BuilderSession);
            } catch (err) {
                if (!cancelled) setError(err instanceof Error ? err.message : 'Could not start the AI Builder.');
            }
        })();

        return () => { cancelled = true; };
    }, [uuid]);

    // --- optional one-click plugin install / update -----------------------------
    const install = useCallback(async () => {
        if (!uuid || installing) return;
        setInstalling(true);
        setInstallMessage(null);
        try {
            const { data } = await http.post<InstallManifest>(`/api/client/servers/${uuid}/ai-builder/install`);
            await pullFile(uuid, data.artifact.directory, data.artifact.url, data.artifact.filename);
            await saveFileContents(uuid, data.config.file, data.config.contents);
            setInstallMessage('Plugin download requested and configuration saved. Check plugins/VictusBuilder.jar in Files, then restart your Paper server to load it.');
        } catch (err) {
            setInstallMessage(err instanceof Error ? err.message : 'Could not install the AI Builder plugin.');
        } finally {
            setInstalling(false);
        }
    }, [uuid, installing]);

    const Container = embedded ? 'section' : ServerContentBlock;

    return (
        <Container title='AI Builder'>
            <div className='mb-4 flex items-center justify-between gap-4'>
                <p className='text-sm text-neutral-400'>
                    Describe a build in plain language and watch it plan, preview and place itself in the world.
                </p>
                {(canCreate && canUpdate) && (
                    <Button.Text disabled={installing} size={Button.Sizes.Small} onClick={() => void install()} className='shrink-0'>
                        {installing ? 'Installing…' : 'Install / update plugin'}
                    </Button.Text>
                )}
            </div>
            {installMessage && <p role='status' className='mb-4 text-sm'>{installMessage}</p>}

            {error ? (
                <div className='rounded-xl border border-red-500/40 bg-red-500/10 p-4 text-sm text-red-300'>{error}</div>
            ) : (
                <div className='relative'>
                    {!session && (
                        <div className='flex items-center gap-2 p-6 text-sm text-neutral-400'>
                            <Spinner size='small' /> Starting the AI Builder…
                        </div>
                    )}
                    {session && <iframe
                        key={uuid}
                        title='Victus AI Builder'
                        className='w-full border-0'
                        style={{ height: '76vh', minHeight: 640 }}
                        srcDoc='<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"></head><body><div id="victus-builder-root" style="height:100vh"></div></body></html>'
                        onLoad={(event) => {
                            void mountRenderer(event.currentTarget, session).catch((err) => {
                                setError(err instanceof Error ? err.message : 'Could not load AI Builder.');
                            });
                        }}
                    />}
                </div>
            )}
        </Container>
    );
};

export default AiBuilderContainer;
