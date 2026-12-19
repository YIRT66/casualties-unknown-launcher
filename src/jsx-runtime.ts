import {jsx as make, jsxs as many} from 'react/jsx-runtime'
import {localized} from './locale'
export {Fragment, type JSX} from 'react/jsx-runtime'
export const jsx: typeof make = (type, props, key) => make(type, localized(type, props), key)
export const jsxs: typeof many = (type, props, key) => many(type, localized(type, props), key)
