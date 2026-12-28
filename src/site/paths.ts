// Where each page lives. GitHub Pages serves the repo under a base path, so
// every URL on the site is built from `siteRoot` rather than written out.
export const siteRoot = import.meta.env.BASE_URL.replace(/\/?$/, '/')

export const appUrl = `${siteRoot}app/`

export const pocketUrl = `${siteRoot}pocket/`

export const privacyUrl = `${siteRoot}privacy/`

export const aboutUrl = `${siteRoot}about/`

export const blogUrl = `${siteRoot}blog/`

export const guideUrl = `${siteRoot}guide/`

export const boardUrl = (query: string) => `${appUrl}#${query}`

export const jamUrl = `${siteRoot}jam/`

/** The combination the lab opens on, from the site and from a new tab. */
export const LAB_OPENS_ON = 'eatsitself'

/** The app's play view, on that combination. */
export const labUrl = `${appUrl}#e=${LAB_OPENS_ON}`
