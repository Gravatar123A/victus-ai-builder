/*
 * VictusBuilder — Paper plugin build.
 *
 * Layout note: `src/main/java` holds the Paper-free "core" (DSL, validator, compiler,
 * generators, JSON bindings). Everything there avoids Bukkit/Paper imports on purpose so it can be
 * unit-tested and compiled offline. Paper-specific glue (commands, listeners, executor, WebSocket
 * client) arrives in Milestone 2 under `com.victus.builder.plugin`.
 *
 * Bump `paperApiVersion` in gradle.properties when a new stable Paper artifact ships.
 */

plugins {
    java
    id("com.gradleup.shadow") version "8.3.0"
}

group = providers.gradleProperty("pluginGroup").get()
version = providers.gradleProperty("pluginVersion").get()

val javaVersion = providers.gradleProperty("javaVersion").get().toInt()
val gsonVersion = providers.gradleProperty("gsonVersion").get()

java {
    toolchain.languageVersion.set(JavaLanguageVersion.of(javaVersion))
    withSourcesJar()
}

repositories {
    mavenCentral()
    maven("https://repo.papermc.io/repository/maven-public/")
    maven("https://oss.sonatype.org/content/groups/public/")
}

dependencies {
    // The Paper API is provided by the server at runtime — never bundled.
    compileOnly("io.papermc.paper:paper-api:${providers.gradleProperty("paperApiVersion").get()}")

    // JSON. Shaded + relocated so we never clash with other plugins' Gson.
    implementation("com.google.code.gson:gson:$gsonVersion")

    // Soft dependencies (WorldEdit/FAWE, WorldGuard, protections) are resolved reflectively at
    // runtime; we compile against the Paper API only to keep the build self-contained.

    testImplementation("org.junit.jupiter:junit-jupiter:5.11.3")
    testRuntimeOnly("org.junit.platform:junit-platform-launcher:1.11.3")
}

tasks.withType<JavaCompile>().configureEach {
    options.encoding = "UTF-8"
    options.release.set(javaVersion)
    options.compilerArgs.addAll(listOf("-Xlint:all", "-Xlint:-serial"))
}

tasks.processResources {
    val props = mapOf(
        "version" to project.version.toString(),
        "paperApiVersion" to providers.gradleProperty("paperApiVersion").get()
    )
    inputs.properties(props)
    filesMatching("plugin.yml") {
        expand(props)
    }
}

tasks.test {
    useJUnitPlatform()
    testLogging {
        events("passed", "skipped", "failed")
    }
}

tasks.shadowJar {
    archiveClassifier.set("")
    relocate("com.google.gson", "com.victus.builder.libs.gson")
    minimize {
        // Keep Gson from being stripped: it is used reflectively by our adapters.
        exclude(dependency("com.google.code.gson:.*"))
    }
}

tasks.build {
    dependsOn(tasks.shadowJar)
}

// Convenience: `gradle runServer` drops a built jar into a throwaway Paper server (optional).
tasks.register<Copy>("installToServer") {
    dependsOn(tasks.shadowJar)
    from(tasks.shadowJar.flatMap { it.archiveFile })
    into(providers.gradleProperty("serverPluginsDir")
        .orElse(layout.buildDirectory.dir("server/plugins").map { it.asFile.absolutePath }))
}
