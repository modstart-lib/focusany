import { app, Menu, nativeTheme, shell, Tray } from 'electron'
import { trayPath } from './icon'
import { AppRuntime } from '../mapi/env'
import { AppConfig } from '../../src/config'
import { t } from './lang'
import { isLinux, isMac } from '../lib/env'
import { InstanceLifecycle } from '../lib/instanceLifecycle'
import { AppsMain } from '../mapi/app/main'

let tray = null

const showApp = () => {
    AppRuntime.mainWindow.show()
    AppRuntime.mainWindow.focus()
}

const hideApp = () => {
    if (isMac) {
        app.dock.hide()
    }
    AppRuntime.mainWindow.hide()
}

const quitApp = () => {
    InstanceLifecycle.markQuit('tray-menu')
    ;(app as any).forceQuit = true
    app.quit()
}

// Windows / Linux draw the icon as-is, so it must follow the panel behind it.
const isDarkPanel = (): boolean => {
    // Ubuntu's shell theme paints the top bar #131313 in light and dark appearance
    // alike (its light stylesheet overrides #panel with #131313 !important), so the
    // panel color there cannot be read from nativeTheme.
    if (isLinux) {
        const desktops = (process.env.XDG_CURRENT_DESKTOP || '').toLowerCase().split(':')
        if (desktops.includes('ubuntu')) {
            return true
        }
    }
    return nativeTheme.shouldUseDarkColors
}

const syncTrayImage = () => {
    if (tray && !tray.isDestroyed()) {
        tray.setImage(trayPath(isDarkPanel()))
    }
}

const ready = () => {
    const contextMenu = Menu.buildFromTemplate([
        {
            label: t('tray.showMain'),
            click: () => {
                showApp()
            },
        },
        {
            label: t('tray.permissionSetup'),
            click: () => {
                AppsMain.windowOpen('setup').then()
            },
        },
        {
            label: t('nav.guide'),
            click: () => {
                AppsMain.windowOpen('guide').then()
            },
        },
        {
            label: t('tray.visitWebsite'),
            click: () => {
                shell.openExternal(AppConfig.website)
            },
        },
        { type: 'separator' },
        {
            label: t('tray.restart'),
            click: () => {
                app.relaunch()
                quitApp()
            },
        },
        {
            label: t('menu.quit'),
            click: () => {
                quitApp()
            },
        },
        { type: 'separator' },
        {
            label: t('about.title'),
            click: () => {
                AppsMain.windowOpen('about').then()
            },
        },
    ])
    tray = new Tray(trayPath(isDarkPanel()))
    tray.setToolTip(AppConfig.name)
    nativeTheme.on('updated', syncTrayImage)
    tray.on('click', () => {
        showApp()
    })
    tray.on('right-click', () => {
        tray.popUpContextMenu(contextMenu)
    })
}

const show = () => {
    if (tray) {
        tray.destroy()
        tray = null
    }
}

export const ConfigTray = {
    ready,
}
