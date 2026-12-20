import {
  aboutUrl,
  appUrl,
  blogUrl,
  guideUrl,
  labUrl,
  privacyUrl,
  siteRoot,
} from './paths.ts'

// Where the site is served from, for the canonical link every page carries and
// for the absolute URLs a shared link unfurls with. The host is GitHub Pages
// and the path is the repo, which is `base` in astro.config.ts — so the path
// half comes from `siteRoot` rather than being written out a second time.
export const ORIGIN = `https://cmdcolin.github.io${siteRoot}`

// What the shared site components say about this product: its name, where its
// pages are, and the links the bar and the footer carry.
const REPO = 'https://github.com/cmdcolin/bender'

export const SITE = {
  name: 'bender',
  home: siteRoot,
  icon: `${siteRoot}favicon.svg`,
  app: appUrl,
  nav: [
    [guideUrl, 'User guide'],
    [labUrl, 'Lab'],
    [blogUrl, 'Blog'],
    [aboutUrl, 'About'],
  ],
  footer: [
    [appUrl, 'Open the app ↗'],
    [guideUrl, 'User guide'],
    [labUrl, 'Lab'],
    [blogUrl, 'Blog'],
    [aboutUrl, 'About'],
    [REPO, 'GitHub ↗'],
    [privacyUrl, 'Privacy'],
    ['https://videoskillet.com/', "bender's sibling: videoskillet ↗"],
  ],
} as const
