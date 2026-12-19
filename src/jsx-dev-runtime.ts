import {jsxDEV as make} from 'react/jsx-dev-runtime'
import {localized} from './locale'
export {Fragment, type JSX} from 'react/jsx-dev-runtime'
export const jsxDEV: typeof make = (type, props, ...rest) => make(type, localized(type, props), ...rest)
