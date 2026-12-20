/**
 * The `createElement` alias every component uses. The bundle never emits JSX:
 * the build strips types only, so components are written with `h(...)` calls.
 *
 * @module dsh-evolve/client/h
 */

import React from 'react'

/** React's element factory. */
export const h = React.createElement

/** Re-export React for the components that need hooks. */
export { React }
