pluginManagement {
    repositories {
        google()
        mavenCentral()
        gradlePluginPortal()
    }
}
dependencyResolutionManagement {
    repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)
    repositories {
        google()
        mavenCentral()
        maven { url = uri("https://jitpack.io") }
        // Motor web del navegador PulsoLink para el reloj (solo ese paquete sale de aquí)
        exclusiveContent {
            forRepository { maven { url = uri("https://maven.mozilla.org/maven2/") } }
            filter { includeGroup("org.mozilla.geckoview") }
        }
    }
}
rootProject.name = "CarlosPNauto"
include(":app")
include(":wear")
// Esferas de reloj: lo común (accesos a PulsoMedia/PulsoMusic, marca, personalizar)
include(":esferas-comun")
// Esferas de reloj (Wear OS): cada carpeta de esferas-de-reloj es una esfera (un APK)
file("esferas-de-reloj").listFiles()
    ?.filter { File(it, "build.gradle.kts").exists() }
    ?.sortedBy { it.name }
    ?.forEach {
        include(":esfera-${it.name}")
        project(":esfera-${it.name}").projectDir = it
    }
