# VictusBuilder (Paper plugin)

The in-game half of Victus AI Builder: it receives build plans from the **Victus AI Gateway** over an
outbound WebSocket, validates and places them safely, and exposes `/vbuild`.

> **Milestone 2 status:** the Paper-free **core** and the **Paper glue** are both complete. The core
> (`dsl, json, validator, compiler, generators, exec, nbt, schem`) compiles and unit-tests without a
> server; the glue (`com.victus.builder.plugin.*`) compiles against `paper-api:1.21.11-R0.1-SNAPSHOT`
> and wires the outbound gateway socket, the tick-budgeted placer, undo/redo, ghost preview,
> `/vbuild`, the build wand and the chest GUI.

## Layout

```
plugin/
  build.gradle.kts            # Paper API (compileOnly) + Gson (shaded/relocated) + JUnit
  gradle.properties           # bump paperApiVersion here
  settings.gradle.kts
  gradlew, gradlew.bat        # Gradle wrapper (8.10.2)
  gradle/wrapper/
  src/main/java/com/victus/builder/
    dsl/          # BuildPlan, BuildOp (36 sealed ops), Vec3, Bounds, Palette, Selector, StyleBible, ...
    json/         # Gson bindings (op-tag + fill-source polymorphic adapters)
    validator/    # PlanValidator, ValidationLimits, BlockCatalog, RegionGuard, ValidationResult
    compiler/     # DslCompiler (flatten combinators, expand generators, apply rotation/mirror),
                  # BlockEstimator, OpMapper/Frame/Mapper, CompiledPlan
    generators/   # GeneratorRegistry + 22 procedural generators (rect_walls, gable_roof, tower, ...)
    exec/         # Paper-free executor core: OpExpander, VoxelBuffer, PlacementCursor, TickThrottle,
                  # HistoryManager/UndoSnapshot, JobJournal, DeterministicRandom, SelectorMatcher
    nbt/          # dependency-free NBT tag model + reader/writer
    schem/        # Sponge Schematic v2/v3 read + v2 write, BlockStateString, SchematicBridge
    plugin/       # Paper glue: VictusBuilderPlugin, BuilderConfig, BlockWriter, PaperWorldView,
                  # Schedulers, TpsMeter, Text, MemoryGuard, job/, history/, preview/, protect/,
                  # ws/, command/, wand/, gui/
  src/main/resources/
    plugin.yml    # commands + permissions
    config.yml    # every runtime setting, mirrored by the REST/WS API
  src/test/java/  # JUnit 5 tests (validator, compiler, generators, JSON, geometry, executor, nbt, schem)
```

The core (`dsl`..`schem`) is **Paper-free on purpose** so it compiles and tests without a server.
Only `com.victus.builder.plugin.*` imports Bukkit/Paper.

## Build with Gradle

```bash
cd plugin
./gradlew build          # compiles, tests, and produces build/libs/VictusBuilder-<version>.jar
```

`paperApiVersion` lives in `gradle.properties`. The project targets **Java 21** and pins the Paper
`1.21.x` line (`1.21.11-R0.1-SNAPSHOT`). The calendar-versioned `26.x` line now requires Java 25, so
it is not used. `api-version` in `plugin.yml` stays the base game version (`1.21`).

## Offline verification (no Gradle, no Paper)

Because the core has zero server dependencies it can be compiled and tested with a bare JDK 21 and two
jars (`gson` and the JUnit console launcher). This is what CI would do to prove the core without
downloading the Paper API:

```powershell
# from the repo root, with gson + junit-console under .libs/
javac -d .build-verify/main -cp .libs/gson-2.11.0.jar (@(dir -Recurse plugin/src/main/java/*.java).FullName)
javac -d .build-verify/test -cp ".build-verify/main;.libs/gson-2.11.0.jar;.libs/junit-console.jar" `
      (@(dir -Recurse plugin/src/test/java/*.java).FullName)
java -jar .libs/junit-console.jar execute --class-path ".build-verify/main;.build-verify/test;.libs/gson-2.11.0.jar" `
     --scan-class-path .build-verify/test
```

## Safety model (already enforced by the core validator)

- **Never execute model output as commands or code.** Only the fixed generator/op vocabulary runs.
- Block allow/deny lists (`DefaultBlockCatalog`; the live Paper catalog replaces it in M2).
- Palette-key and namespaced-id checks, block-state sanity, bounds/height/volume caps, section
  dependency acyclicity, world-border and (hookable) protected-region guards.
- All user/model text is treated as untrusted data (see `prompts/README.md`).
