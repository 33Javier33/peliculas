plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

// Número de versión: el de la compilación en GitHub (así cada APK nuevo actualiza al anterior)
val buildNumber = (System.getenv("GITHUB_RUN_NUMBER") ?: "1").toInt()

// Receptor propio de Chromecast (la TV muestra «PulsoMedia» o «PulsoMusic» en vez de «Default Media
// Receiver»): su ID se registra en la consola de Google Cast y se guarda en las variables del
// repositorio (CAST_APP_ID_MEDIA / CAST_APP_ID_MUSIC). Sin ID, el receptor estándar de Google.
fun castId(name: String): String = (System.getenv(name) ?: "").trim().uppercase().takeIf { Regex("^[0-9A-F]{8}$").matches(it) } ?: "CC1AD845"

android {
    namespace = "cl.carlospnauto.app"
    compileSdk = 35

    defaultConfig {
        applicationId = "cl.carlospnauto.app"
        minSdk = 26
        targetSdk = 35
        versionCode = buildNumber
        versionName = "1.0.$buildNumber"
        // Dirección de la app web que se abre dentro de la app
        buildConfigField("String", "WEB_URL", "\"https://peliculas-neon.vercel.app\"")
    }

    // Dos apps del mismo código:
    //  - PulsoMedia (completa): películas, videos, TV, música y radios
    //  - PulsoMusic (solo música): música, radios y videos musicales. Se instala aparte (otro
    //    identificador) y tiene su propia numeración (empezó en 1.0.1)
    flavorDimensions += "app"
    productFlavors {
        create("media") {
            dimension = "app"
            applicationId = "cl.carlospnauto.app"
            buildConfigField("String", "START_PATH", "\"/\"")
            buildConfigField("String", "FLAVOR_NAME", "\"media\"")
            buildConfigField("String", "STORAGE_ROOT", "\"Music/PulsoMedia\"")
            buildConfigField("String", "BRAND", "\"PulsoMedia\"")
            buildConfigField("String", "CAST_APP_ID", "\"${castId("CAST_APP_ID_MEDIA")}\"")
            buildConfigField("String", "OTHER_APP", "\"cl.carlospnauto.music\"")
        }
        create("music") {
            dimension = "app"
            applicationId = "cl.carlospnauto.music"
            versionName = "1.0.${(buildNumber - 53).coerceAtLeast(1)}"
            buildConfigField("String", "START_PATH", "\"/music\"")
            buildConfigField("String", "FLAVOR_NAME", "\"music\"")
            // Misma carpeta de descargas que PulsoMedia: en el mismo teléfono las dos apps comparten
            // lo descargado (no se baja dos veces)
            buildConfigField("String", "STORAGE_ROOT", "\"Music/PulsoMedia\"")
            buildConfigField("String", "BRAND", "\"PulsoMusic\"")
            buildConfigField("String", "CAST_APP_ID", "\"${castId("CAST_APP_ID_MUSIC")}\"")
            buildConfigField("String", "OTHER_APP", "\"cl.carlospnauto.app\"")
        }
    }

    // Firma: una propia si está configurada en los secretos de GitHub (ANDROID_KEYSTORE_*);
    // si no, la de depuración, que GitHub guarda entre compilaciones (caché privada) para que
    // cada APK nuevo se instale encima del anterior sin desinstalar.
    val keystorePath = System.getenv("ANDROID_KEYSTORE_FILE")
    signingConfigs {
        if (!keystorePath.isNullOrBlank() && file(keystorePath).exists()) {
            create("release") {
                storeFile = file(keystorePath)
                storePassword = System.getenv("ANDROID_KEYSTORE_PASSWORD")
                keyAlias = System.getenv("ANDROID_KEY_ALIAS")
                keyPassword = System.getenv("ANDROID_KEY_PASSWORD")
            }
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            signingConfig = signingConfigs.findByName("release") ?: signingConfigs.getByName("debug")
        }
    }

    buildFeatures {
        buildConfig = true
    }

    compileOptions {
        // NewPipe Extractor necesita las bibliotecas de Java modernas en Android antiguo
        isCoreLibraryDesugaringEnabled = true
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions {
        jvmTarget = "17"
    }

    packaging {
        resources {
            excludes += setOf("META-INF/*.kotlin_module", "META-INF/LICENSE*", "META-INF/NOTICE*", "META-INF/DEPENDENCIES")
        }
    }
}

dependencies {
    coreLibraryDesugaring("com.android.tools:desugar_jdk_libs_nio:2.1.2")
    implementation("androidx.core:core-ktx:1.13.1")
    implementation("androidx.appcompat:appcompat:1.7.0")
    implementation("androidx.media:media:1.7.0")
    // Extrae el audio y el video de YouTube desde el propio teléfono (como NewPipe)
    implementation("com.github.TeamNewPipe:NewPipeExtractor:6faf40681e")
    implementation("com.squareup.okhttp3:okhttp:4.12.0")
    // Pequeño servidor local: entrega el audio al reproductor de la app
    implementation("org.nanohttpd:nanohttpd:2.3.1")
    // Reproductor del teléfono para toda la música (sin silencio entre canciones)
    implementation("androidx.media3:media3-exoplayer:1.4.1")
    implementation("androidx.media3:media3-datasource:1.4.1")
    // Reloj (Wear OS): mensajes entre la app del reloj y la del teléfono
    implementation("com.google.android.gms:play-services-wearable:19.0.0")
    // Transmitir a la TV (Chromecast / Google TV) desde la app
    implementation("com.google.android.gms:play-services-cast-framework:21.5.0")
    implementation("androidx.mediarouter:mediarouter:1.7.0")
}
