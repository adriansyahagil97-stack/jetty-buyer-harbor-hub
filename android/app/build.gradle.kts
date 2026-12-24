import java.util.Properties

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

// Release signing comes from android/signing.properties, which is never committed (see .gitignore).
val signing = Properties().apply {
    val file = rootProject.file("signing.properties")
    if (file.exists()) file.inputStream().use { load(it) }
}

android {
    namespace = "id.jettyflow.penerima"
    compileSdk = 35

    defaultConfig {
        applicationId = "id.jettyflow.penerima"
        // 28 (Android 9): the first version whose notifications say whether a chat is a group.
        minSdk = 28
        targetSdk = 35
        versionCode = 2
        versionName = "0.2.0-uji"
        // Stage 0 talks only to the Preview. Not editable in the app, so it cannot be pointed elsewhere.
        buildConfigField("String", "BASE_URL", "\"https://jettyflow-preview.adriansyahagil97.workers.dev\"")
    }

    signingConfigs {
        if (signing.getProperty("storeFile") != null) {
            create("release") {
                storeFile = rootProject.file(signing.getProperty("storeFile"))
                storePassword = signing.getProperty("storePassword")
                keyAlias = signing.getProperty("keyAlias")
                keyPassword = signing.getProperty("keyPassword")
            }
        }
    }

    buildTypes {
        release {
            // Not minified: the APK stays easy to inspect against this source.
            isMinifyEnabled = false
            isDebuggable = false
            signingConfig = signingConfigs.findByName("release")
        }
    }

    buildFeatures { buildConfig = true }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions { jvmTarget = "17" }

    testOptions { unitTests.isReturnDefaultValues = false }
}

// No third-party library in the app: only Android itself and the Kotlin standard library.
dependencies {
    testImplementation("junit:junit:4.13.2")
    testImplementation("org.json:json:20240303")
}
