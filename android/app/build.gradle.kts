plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

// La firma arriva dall'ambiente (segreti GitHub): nel repository non c'è nessuna chiave
val keystore: String? = System.getenv("KEYSTORE_FILE")

android {
    namespace = "it.pokewhirlpool.reader"
    compileSdk = 35

    defaultConfig {
        applicationId = "it.pokewhirlpool.reader"
        minSdk = 26
        targetSdk = 35
        versionCode = System.getenv("VERSION_CODE")?.toInt() ?: 1
        versionName = "1.0"
    }
    signingConfigs {
        if (keystore != null) create("release") {
            storeFile = file(keystore)
            storePassword = System.getenv("KEYSTORE_PASSWORD")
            keyAlias = "reader"
            keyPassword = System.getenv("KEYSTORE_PASSWORD")
        }
    }
    buildTypes {
        release { signingConfig = signingConfigs.findByName("release") }
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions { jvmTarget = "17" }
}
