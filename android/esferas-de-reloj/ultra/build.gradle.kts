plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("org.jetbrains.kotlin.plugin.compose")
}

// Pulso Ultra: segundo sistema (launcher) para el reloj: esfera modular que cambia con la rueda, panel rápido, linterna, pantalla FSTN y configuración.
// Se publica junto a las apps con el mismo número de versión.
// Versión según los cambios de la esfera (y de esferas-comun): solo sube si la esfera cambió, así
// la app del reloj sabe cuáles hay que actualizar. Desde 1000 (antes era el número de compilación).
val faceChanges = providers.exec {
    commandLine("git", "rev-list", "--count", "HEAD", "--", projectDir.absolutePath, rootProject.file("esferas-comun").absolutePath)
    isIgnoreExitValue = true
}.standardOutput.asText.get().trim().toIntOrNull() ?: 0

android {
    namespace = "cl.carlospnauto.ultra"
    compileSdk = 35

    defaultConfig {
        applicationId = "cl.carlospnauto.esfera.ultra"
        minSdk = 30
        targetSdk = 34
        versionCode = 1000 + faceChanges
        versionName = "2.$faceChanges"
    }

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
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), rootProject.file("esferas-comun/proguard-esferas.pro"))
            signingConfig = signingConfigs.findByName("release") ?: signingConfigs.getByName("debug")
        }
    }

    buildFeatures {
        compose = true
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions {
        jvmTarget = "17"
    }
}

dependencies {
    implementation("androidx.core:core-ktx:1.13.1")
    implementation("androidx.activity:activity-compose:1.9.3")
    implementation("androidx.wear.compose:compose-material:1.4.1")
    implementation("androidx.wear.compose:compose-foundation:1.4.1")
    implementation("androidx.compose.material:material-icons-extended:1.7.5")
    // Pantalla siempre activa (bajo consumo) dentro de la pantalla de inicio
    implementation("androidx.wear:wear:1.3.0")
}
