add_custom_command (
    OUTPUT ${resources}/addon.res
    DEPENDS ${resourceSources} palette/resources/addon.rc2
    COMMAND ${compileResources}
    VERBATIM
)
target_sources (palette PRIVATE ${resources}/addon.res)
set_source_files_properties (${resources}/addon.res PROPERTIES EXTERNAL_OBJECT TRUE GENERATED TRUE)

if (AC_VERSION LESS 27)
    set (devkitLibrary ${AC_API_DEVKIT_DIR}/Lib/Win/ACAP_STAT.lib)
else ()
    set (devkitLibrary ${AC_API_DEVKIT_DIR}/Lib/ACAP_STAT.lib)
endif ()
file (GLOB devkitModuleLibraries ${AC_API_DEVKIT_DIR}/Modules/*/*/*.lib)

set_target_properties (palette PROPERTIES SUFFIX .apx RUNTIME_OUTPUT_DIRECTORY ${CMAKE_BINARY_DIR}/out)
target_compile_definitions (palette PRIVATE UNICODE _UNICODE _CRT_SECURE_NO_WARNINGS)
target_compile_options (palette PRIVATE /Zc:wchar_t- /wd4499 /wd4828)
target_link_options (palette PRIVATE /export:GetExportedFuncAddrs,@1 /export:SetImportedFuncAddrs,@2)
target_link_libraries (palette PRIVATE ${devkitLibrary} ${devkitModuleLibraries})
