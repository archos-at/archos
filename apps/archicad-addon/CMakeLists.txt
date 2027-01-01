cmake_minimum_required (VERSION 3.24)
set (AC_VERSION "" CACHE STRING "Archicad version to build the add-on for; empty builds the core and its tests only")
set (AC_API_DEVKIT_DIR "" CACHE PATH "Support folder of the matching Archicad API DevKit")
if (AC_VERSION AND EXISTS "${AC_API_DEVKIT_DIR}/Frameworks")
    include (cmake/macos_target.cmake)
endif ()
project (WorkspacePanel LANGUAGES CXX)

set (ADDON_DEVELOPER_ID "" CACHE STRING "Developer id registered with Graphisoft")
set (ADDON_LOCAL_ID "" CACHE STRING "Add-on id registered with Graphisoft")

set (CMAKE_CXX_STANDARD 14)
set (CMAKE_CXX_STANDARD_REQUIRED ON)
set (CMAKE_CXX_EXTENSIONS OFF)
set (CMAKE_MSVC_RUNTIME_LIBRARY MultiThreadedDLL)

set (REPOSITORY ${CMAKE_CURRENT_SOURCE_DIR}/../..)
set (IDENTITY ${REPOSITORY}/packages/brand/identity.json)
set (CONTRACT ${REPOSITORY}/contracts/cad-addon-pipe.json)
set_property (DIRECTORY APPEND PROPERTY CMAKE_CONFIGURE_DEPENDS addon.json ${IDENTITY} ${CONTRACT})
file (READ addon.json addonJson)
file (READ ${IDENTITY} identityJson)
string (JSON PRODUCT_NAME GET "${identityJson}" name)
string (JSON PRODUCT_DOMAIN GET "${identityJson}" domain)
string (REPLACE "." ";" domainParts ${PRODUCT_DOMAIN})
list (REVERSE domainParts)
list (JOIN domainParts "." PACKAGE_ID)
string (APPEND PACKAGE_ID ".workspace-panel")
string (JSON ADDON_VERSION GET "${addonJson}" version)
string (JSON DEFAULT_WORKSPACE_URL GET "${addonJson}" defaultWorkspaceUrl)
string (JSON GERMAN_EDITIONS GET "${addonJson}" germanEditions)
string (REGEX REPLACE "[^A-Z]+" " " GERMAN_EDITIONS "${GERMAN_EDITIONS}")
file (READ ${CONTRACT} contractJson)
string (JSON INSTALLATION_PLACE GET "${contractJson}" places installation)
string (JSON PICTURE_PLACE GET "${contractJson}" places picture)
foreach (key parameter lists stamps check)
    string (JSON TASK_${key} GET "${contractJson}" places tasks ${key})
endforeach ()
file (CONFIGURE OUTPUT ${CMAKE_CURRENT_BINARY_DIR}/contract/places.hpp
    CONTENT "#pragma once\n\nnamespace workspace_panel {\n\n\
const char* const InstallationPlace = \"@INSTALLATION_PLACE@\";\n\
const char* const PicturePlace = \"@PICTURE_PLACE@\";\n\
const char* const TaskParameter = \"@TASK_parameter@\";\n\
const char* const ListsTask = \"@TASK_lists@\";\n\
const char* const StampsTask = \"@TASK_stamps@\";\n\
const char* const CheckTask = \"@TASK_check@\";\n\n}\n" @ONLY)
string (JSON PIPE_VERSION GET "${contractJson}" version)
foreach (field newerExitCode firstStatusSeconds shortRunSeconds shortRunsUntilBad)
    string (JSON START_${field} GET "${contractJson}" start ${field})
endforeach ()
string (JSON VERSIONS_FOLDER GET "${contractJson}" versions folder)
string (JSON VERIFIED_FILE GET "${contractJson}" versions verified name)
string (JSON BAD_FILE GET "${contractJson}" versions bad name)
file (CONFIGURE OUTPUT ${CMAKE_CURRENT_BINARY_DIR}/contract/pipe.hpp
    CONTENT "#pragma once\n\n#include <cstdint>\n\nnamespace workspace_panel {\n\n\
const int PipeVersion = @PIPE_VERSION@;\n\
const int NewerConnectorExit = @START_newerExitCode@;\n\
const std::int64_t FirstStatusMs = @START_firstStatusSeconds@ * 1000;\n\
const std::int64_t ShortRunMs = @START_shortRunSeconds@ * 1000;\n\
const int ShortRunsUntilBad = @START_shortRunsUntilBad@;\n\
const char* const VersionsFolder = \"@VERSIONS_FOLDER@\";\n\
const char* const VerifiedFile = \"@VERIFIED_FILE@\";\n\
const char* const BadFile = \"@BAD_FILE@\";\n\
const char* const ConnectorRelease = \"@ADDON_VERSION@\";\n\
const char* const ProductName = \"@PRODUCT_NAME@\";\n\n}\n" @ONLY)

if (MSVC)
    add_compile_options (/utf-8 /EHsc /MP)
    set (STRICT_WARNINGS /W4 /WX /wd4458)
else ()
    set (STRICT_WARNINGS -Wall -Wextra -Wpedantic -Werror)
endif ()

include (FetchContent)
string (JSON RAPIDJSON_COMMIT GET "${addonJson}" rapidjson commit)
string (JSON RAPIDJSON_SHA256 GET "${addonJson}" rapidjson sha256)
FetchContent_Declare (rapidjson
    URL https://github.com/Tencent/rapidjson/archive/${RAPIDJSON_COMMIT}.tar.gz
    URL_HASH SHA256=${RAPIDJSON_SHA256}
    SOURCE_SUBDIR include
)
FetchContent_MakeAvailable (rapidjson)

add_library (core STATIC
    core/connector_messages.cpp
    core/connector_session.cpp
    core/connector_versions.cpp
    core/greeting.cpp
    core/json_object.cpp
    core/line_reader.cpp
    core/machine_policy.cpp
    core/page_watch.cpp
    core/pages.cpp
    core/project_watch.cpp
    core/restart_policy.cpp
    core/texts.cpp
    core/workspace_address.cpp
)
target_include_directories (core PUBLIC core ${CMAKE_CURRENT_BINARY_DIR}/contract)
target_include_directories (core SYSTEM PRIVATE ${rapidjson_SOURCE_DIR}/include)
target_compile_options (core PRIVATE ${STRICT_WARNINGS})
target_compile_definitions (core PRIVATE "PRODUCT_NAME=\"${PRODUCT_NAME}\"" "PACKAGE_ID=\"${PACKAGE_ID}\"" "GERMAN_EDITIONS=\"${GERMAN_EDITIONS}\"")

if (WIN32)
    add_library (platform STATIC
        platform/windows/child_process.cpp
        platform/windows/machine_telemetry.cpp
        platform/windows/main_thread.cpp
        platform/windows/pointer_shape.cpp
        platform/windows/system.cpp
        platform/staged_connectors.cpp
        platform/windows/wide_text.cpp
    )
    target_include_directories (platform PUBLIC platform)
    target_link_libraries (platform PUBLIC core PRIVATE advapi32 shell32 user32)
    target_compile_definitions (platform PRIVATE UNICODE _UNICODE NOMINMAX WIN32_LEAN_AND_MEAN _WIN32_WINNT=0x0A00)
    target_compile_options (platform PRIVATE ${STRICT_WARNINGS})
else ()
    find_package (Threads REQUIRED)
    add_library (platform STATIC
        platform/posix/child_process.cpp
        platform/posix/machine_telemetry.cpp
        platform/posix/module_folder.cpp
        platform/posix/pointer_shape.cpp
        platform/posix/process_group.cpp
        platform/posix/system.cpp
        platform/staged_connectors.cpp
    )
    target_include_directories (platform PUBLIC platform platform/posix)
    target_link_libraries (platform PUBLIC core PRIVATE Threads::Threads ${CMAKE_DL_LIBS})
    target_compile_options (platform PRIVATE ${STRICT_WARNINGS})
endif ()
if (APPLE)
    target_sources (platform PRIVATE platform/macos/browser.cpp platform/macos/main_thread.cpp)
    target_link_libraries (platform PRIVATE "-framework CoreFoundation" "-framework CoreServices")
endif ()

if (MSVC)
    foreach (library core platform)
        target_compile_definitions (${library} PUBLIC _ITERATOR_DEBUG_LEVEL=0)
    endforeach ()
endif ()

include (CTest)
if (BUILD_TESTING)
    add_subdirectory (tests)
endif ()

if (AC_VERSION)
    include (cmake/palette.cmake)
endif ()
