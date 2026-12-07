import fontUrl from 'vazirmatn/fonts/webfonts/Vazirmatn[wght].woff2?url';
/** The @font-face of the app font for a page that is printed in a frame of its own. */
export const fontCss = () => `@font-face { font-family: 'Vazirmatn'; src: url('${location.origin}${fontUrl}') format('woff2'); font-weight: 100 900; }`;
