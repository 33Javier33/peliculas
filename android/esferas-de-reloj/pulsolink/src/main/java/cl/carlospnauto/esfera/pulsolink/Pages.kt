package cl.carlospnauto.esfera.pulsolink

import android.content.Context
import android.net.Uri
import org.json.JSONArray
import org.json.JSONObject

data class Page(val title: String, val url: String)

/** Favoritos, páginas recientes y tamaño de letra, guardados en el reloj */
class Pages(context: Context) {

    private val sp = context.getSharedPreferences("pulsolink", Context.MODE_PRIVATE)

    val favorites get() = read("favorites")
    val recent get() = read("recent")

    var textSize: Float
        get() = sp.getFloat("textSize", 1f)
        set(value) = sp.edit().putFloat("textSize", value).apply()

    fun visited(page: Page) =
        write("recent", (listOf(page) + recent.filter { it.url != page.url }).take(12))

    fun clearRecent() = write("recent", emptyList())

    fun isFavorite(url: String) = favorites.any { it.url == url }

    fun toggleFavorite(page: Page) {
        val list = favorites
        write("favorites", if (isFavorite(page.url)) list.filter { it.url != page.url } else listOf(page) + list)
    }

    private fun read(key: String): List<Page> = runCatching {
        val array = JSONArray(sp.getString(key, "[]"))
        (0 until array.length()).map { i ->
            array.getJSONObject(i).let { Page(it.getString("t"), it.getString("u")) }
        }
    }.getOrDefault(emptyList())

    private fun write(key: String, pages: List<Page>) {
        val array = JSONArray()
        pages.forEach { array.put(JSONObject().put("t", it.title).put("u", it.url)) }
        sp.edit().putString(key, array.toString()).apply()
    }

    companion object {
        private val HOST = Regex("^[\\p{L}\\p{N}-]+(\\.[\\p{L}\\p{N}-]+)+(:\\d+)?([/?#].*)?$")

        /** Lo dictado o escrito: una dirección se abre, lo demás se busca */
        fun address(input: String): String {
            val text = input.trim()
            // El dictado suele poner espacios: «emol . com»
            val joined = text.replace(Regex("\\s*\\.\\s*"), ".")
            return when {
                text.startsWith("https://", true) || text.startsWith("http://", true) -> text
                HOST.matches(joined) -> "https://$joined"
                else -> "https://duckduckgo.com/?q=" + Uri.encode(text)
            }
        }
    }
}
