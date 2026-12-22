if (NOT MSVC)
    message (FATAL_ERROR "The add-on itself is built with MSVC on Windows only")
endif ()
if (NOT EXISTS "${AC_API_DEVKIT_DIR}/Inc/ACAPinc.h")
    message (FATAL_ERROR "AC_API_DEVKIT_DIR must be the Support folder of an Archicad API DevKit")
endif ()
if ((ADDON_DEVELOPER_ID AND NOT ADDON_LOCAL_ID) OR (ADDON_LOCAL_ID AND NOT ADDON_DEVELOPER_ID))
    message (FATAL_ERROR "ADDON_DEVELOPER_ID and ADDON_LOCAL_ID belong together: give both or neither")
endif ()
if (NOT ADDON_DEVELOPER_ID)
    message (WARNING "DEVELOPMENT BUILD: no id registered with Graphisoft, so Archicad loads the add-on in demo mode only")
endif ()

find_package (Python 3.12 REQUIRED COMPONENTS Interpreter)

set (resources ${CMAKE_BINARY_DIR}/resources)
add_custom_command (
    OUTPUT ${resources}/addon.res
    DEPENDS
        palette/resources/addon.grc
        palette/resources/addon.rc2
        palette/resource_ids.hpp
        tools/compile_resources.py
    COMMAND ${Python_EXECUTABLE} ${CMAKE_CURRENT_SOURCE_DIR}/tools/compile_resources.py
        --devkit ${AC_API_DEVKIT_DIR} --archicad ${AC_VERSION}
        --product ${PRODUCT_NAME} --addon-version ${ADDON_VERSION}
        --developer-id=${ADDON_DEVELOPER_ID} --local-id=${ADDON_LOCAL_ID}
        --out ${resources}
    VERBATIM
)

add_library (palette SHARED
    palette/connector_host.cpp
    palette/devkit.cpp
    palette/installation.cpp
    palette/main.cpp
    palette/workspace_palette.cpp
    ${resources}/addon.res
)
set_source_files_properties (${resources}/addon.res PROPERTIES EXTERNAL_OBJECT TRUE GENERATED TRUE)

if (AC_VERSION LESS 27)
    set (devkitStandard 14)
    set (devkitLibrary ${AC_API_DEVKIT_DIR}/Lib/Win/ACAP_STAT.lib)
elseif (AC_VERSION LESS 29)
    set (devkitStandard 17)
    set (devkitLibrary ${AC_API_DEVKIT_DIR}/Lib/ACAP_STAT.lib)
else ()
    set (devkitStandard 20)
    set (devkitLibrary ${AC_API_DEVKIT_DIR}/Lib/ACAP_STAT.lib)
endif ()
file (GLOB devkitModules LIST_DIRECTORIES true ${AC_API_DEVKIT_DIR}/Modules/*)
file (GLOB devkitModuleLibraries ${AC_API_DEVKIT_DIR}/Modules/*/*/*.lib)

set_target_properties (palette PROPERTIES
    CXX_STANDARD ${devkitStandard}
    OUTPUT_NAME WorkspacePanel_AC${AC_VERSION}
    SUFFIX .apx
    RUNTIME_OUTPUT_DIRECTORY ${CMAKE_BINARY_DIR}/out
)
target_include_directories (palette PRIVATE palette)
target_include_directories (palette SYSTEM PRIVATE ${AC_API_DEVKIT_DIR}/Inc ${devkitModules})
target_compile_definitions (palette PRIVATE
    UNICODE _UNICODE ACExtension _CRT_SECURE_NO_WARNINGS "DEFAULT_WORKSPACE_URL=\"${DEFAULT_WORKSPACE_URL}\"")
target_compile_options (palette PRIVATE ${STRICT_WARNINGS} /Zc:wchar_t- /wd4499 /wd4828)
target_link_options (palette PRIVATE /export:GetExportedFuncAddrs,@1 /export:SetImportedFuncAddrs,@2)
target_link_libraries (palette PRIVATE core platform ${devkitLibrary} ${devkitModuleLibraries})
