import { buildResolve, extraResolve, isMac } from '../lib/env'

export const logoPath = buildResolve('logo.png')
export const icoLogoPath = buildResolve('logo.ico')
export const icnsLogoPath = buildResolve('logo.icns')

/**
 * macOS template images are recolored by the system, so the glyph color only matters
 * on Windows / Linux, where the icon is drawn as-is. Those panels are dark on Windows
 * dark mode and always dark on Ubuntu, so ship both a dark glyph (icon.png) and a
 * white glyph (icon-on-dark.png) of the same shape.
 */
export const trayPath = (darkPanel: boolean): string => {
    if (isMac) {
        return extraResolve('osx/tray/iconTemplate.png')
    }
    return extraResolve(darkPanel ? 'common/tray/icon-on-dark.png' : 'common/tray/icon.png')
}
