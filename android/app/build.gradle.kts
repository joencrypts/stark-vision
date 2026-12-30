import java.util.Properties

plugins { id("com.android.application") }

val local = Properties()
rootProject.file("local.properties").takeIf { it.isFile }?.inputStream()?.use { local.load(it) }

android {
    namespace = "app.starkvision"
    compileSdk = 37
    defaultConfig {
        applicationId = "app.starkvision"
        minSdk = 31
        targetSdk = 36
        versionCode = 1
        versionName = "0.1.0"
        manifestPlaceholders["mwdat_application_id"] = local.getProperty("mwdat_application_id", "0")
        manifestPlaceholders["mwdat_client_token"] = local.getProperty("mwdat_client_token", "0")
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}

dependencies {
    testImplementation("junit:junit:4.13.2")
    implementation(project(":inference"))
    implementation("androidx.activity:activity-ktx:1.13.0")
    implementation("androidx.lifecycle:lifecycle-runtime-ktx:2.11.1")
    implementation("androidx.exifinterface:exifinterface:1.4.2")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.11.0")
    implementation("com.meta.wearable:mwdat-core:1.2.0")
    implementation("com.meta.wearable:mwdat-camera:1.2.0")
}
