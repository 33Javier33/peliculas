package cl.carlospnauto.sistema

import android.app.WallpaperManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.view.View

/**
 * Esferas instaladas en el reloj (las de la tienda Carlos P. Nauto y cualquier otra). El sistema se
 * dibuja transparente encima de la esfera que tenga puesta el reloj (que es el «fondo de pantalla» de
 * Wear OS), le pasa los toques y sigue manejando los menús, las notificaciones y los gestos.
 */
object Wall {
    /** Elegida en el sistema: usar la esfera puesta en el reloj */
    const val FACE = "reloj"

    class Face(val label: String, val pkg: String, val cls: String) {
        /** De la tienda (misma marca) */
        val ours get() = pkg.startsWith("cl.carlospnauto.esfera.")
    }

    /** Esferas instaladas (las de la tienda primero) */
    @Suppress("DEPRECATION")
    fun installed(c: Context): List<Face> {
        val pm = c.packageManager
        val i = Intent("android.service.wallpaper.WallpaperService").addCategory("com.google.android.wearable.watchface.category.WATCH_FACE")
        return runCatching { pm.queryIntentServices(i, PackageManager.GET_META_DATA) }.getOrDefault(emptyList())
            .map { Face(it.loadLabel(pm).toString(), it.serviceInfo.packageName, it.serviceInfo.name) }
            .distinctBy { it.pkg + "/" + it.cls }
            .sortedWith(compareBy({ !it.ours }, { it.label.lowercase() }))
    }

    /** La esfera puesta ahora en el reloj */
    fun current(c: Context): ComponentName? = runCatching { WallpaperManager.getInstance(c).wallpaperInfo?.component }.getOrNull()

    /** Poner una esfera en el reloj. false si este reloj no deja hacerlo desde otra app */
    fun set(c: Context, f: Face): Boolean {
        val comp = ComponentName(f.pkg, f.cls)
        if (current(c) == comp) return true
        val tries = listOf(
            Intent(WallpaperManager.ACTION_CHANGE_LIVE_WALLPAPER).putExtra(WallpaperManager.EXTRA_LIVE_WALLPAPER_COMPONENT, comp),
            Intent("com.google.android.wearable.action.CHANGE_WATCH_FACE").putExtra("watch_face_component", comp),
        )
        for (i in tries) {
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            if (i.resolveActivity(c.packageManager) != null && runCatching { c.startActivity(i) }.isSuccess) return true
        }
        return false
    }

    /** Toque sobre la esfera: se lo pasa a ella (sus accesos y botones funcionan igual) */
    fun tap(v: View, x: Float, y: Float) {
        runCatching { WallpaperManager.getInstance(v.context).sendWallpaperCommand(v.windowToken, WallpaperManager.COMMAND_TAP, x.toInt(), y.toInt(), 0, null) }
    }
}
