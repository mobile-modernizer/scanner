plugins {
    id("com.android.application")
}

val chosenTarget: Int = computeTarget()

android {
    defaultConfig {
        applicationId = "com.example.app"
        targetSdk = chosenTarget
    }
}
