if (NOT MSVC AND NOT APPLE)
    message (FATAL_ERROR "The add-on itself is built with MSVC on Windows or with Xcode's tools on macOS")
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
set (resourceSources palette/resources/addon.grc palette/resource_ids.hpp tools/compile_resources.py)
set (compileResources
    ${Python_EXECUTABLE} ${CMAKE_CURRENT_SOURCE_DIR}/tools/compile_resources.py
    --devkit ${AC_API_DEVKIT_DIR} --archicad ${AC_VERSION}
    --product ${PRODUCT_NAME} --addon-version ${ADDON_VERSION}
    --developer-id=${ADDON_DEVELOPER_ID} --local-id=${ADDON_LOCAL_ID}
    --out ${resources}
)

if (AC_VERSION LESS 27)
    set (devkitStandard 14)
elseif (AC_VERSION LESS 29)
    set (devkitStandard 17)
else ()
    set (devkitStandard 20)
endif ()
file (GLOB devkitModules LIST_DIRECTORIES true ${AC_API_DEVKIT_DIR}/Modules/*)

if (MSVC)
    set (addonKind SHARED)
else ()
    set (addonKind MODULE)
endif ()
add_library (palette ${addonKind}
    palette/connector_host.cpp
    palette/devkit.cpp
    palette/dock_place.cpp
    palette/installation.cpp
    palette/main.cpp
    palette/workspace_palette.cpp
)
set_target_properties (palette PROPERTIES CXX_STANDARD ${devkitStandard} OUTPUT_NAME WorkspacePanel_AC${AC_VERSION})
target_include_directories (palette PRIVATE palette)
target_include_directories (palette SYSTEM PRIVATE ${AC_API_DEVKIT_DIR}/Inc ${devkitModules})
target_compile_definitions (palette PRIVATE ACExtension "DEFAULT_WORKSPACE_URL=\"${DEFAULT_WORKSPACE_URL}\"")
target_compile_options (palette PRIVATE ${STRICT_WARNINGS})
target_link_libraries (palette PRIVATE core platform)

if (MSVC)
    include (cmake/palette_windows.cmake)
else ()
    include (cmake/palette_macos.cmake)
endif ()
