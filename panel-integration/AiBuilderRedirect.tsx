import React from 'react';
import { Redirect, useRouteMatch } from 'react-router-dom';

/** Preserve existing bookmarks while the builder lives inside AI Developer. */
export default function AiBuilderRedirect() {
    const match = useRouteMatch<{ id: string }>();
    return <Redirect to={`/server/${match.params.id}?ai-dev=builder`} />;
}
