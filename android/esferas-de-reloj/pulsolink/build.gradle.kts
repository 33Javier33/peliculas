plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

// PulsoLink para el reloj: navegador web. Wear OS no trae WebView, así que lleva su propio motor
// (GeckoView, el de Firefox). Por eso pesa más que una esfera.
// Versión según los cambios de la esfera (y de esferas-comun): solo sube si la esfera cambió, así
// la app del reloj sabe cuáles hay que actualizar. Desde 1000 (antes era el número de compilación).
val faceChanges = providers.exec {
    commandLine("git", "rev-list", "--count", "HEAD", "--", projectDir.absolutePath, rootProject.file("esferas-comun").absolutePath)
    isIgnoreExitValue = true
}.standardOutput.asText.get().trim().toIntOrNull() ?: 0

android {
    namespace = "cl.carlospnauto.esfera.pulsolink"
    compileSdk = 35

    defaultConfig {
        applicationId = "cl.carlospnauto.esfera.pulsolink"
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


    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions {
        jvmTarget = "17"
    }
}

android {
    packaging {
        // El motor va comprimido dentro del APK: menos MB que pasar al reloj
        jniLibs.useLegacyPackaging = true
    }
    // Esta revisión viene hecha para un Kotlin más nuevo y se cae con el del proyecto (no se usa LiveData)
    lint { disable += "NullSafeMutableLiveData" }
}

// GeckoView pide versiones más nuevas que las herramientas de este proyecto (AGP 8.7, Kotlin 2.0): se
// queda en la 150, la última sin exigir otras, con estas dos bibliotecas en versiones que sirven aquí.
configurations.configureEach {
    resolutionStrategy.force("androidx.core:core:1.16.0", "androidx.core:core-ktx:1.16.0")
    // Solo al compilar: dentro del APK va la de Kotlin que pide el motor
    if (name.endsWith("CompileClasspath")) resolutionStrategy.force("org.jetbrains.kotlin:kotlin-stdlib:2.0.21")
}

dependencies {
    implementation("androidx.core:core-ktx:1.16.0")
    implementation("androidx.activity:activity-ktx:1.9.3")
    // Escribir con la voz o el teclado del reloj
    implementation("androidx.wear:wear-input:1.1.0")
    // Abrir la página en el teléfono
    implementation("androidx.wear:wear-remote-interactions:1.0.0")
    // Solo 32 bits (armeabi-v7a), lo que usan los relojes con Wear OS
    implementation("org.mozilla.geckoview:geckoview-armeabi-v7a:150.0.20260511200624")
}
