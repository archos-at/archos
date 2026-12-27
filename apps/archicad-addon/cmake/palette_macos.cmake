string (JSON productDomain GET "${identityJson}" domain)
string (REPLACE "." ";" domainParts ${productDomain})
list (REVERSE domainParts)
list (JOIN domainParts "." reversedDomain)
set (bundleName WorkspacePanel_AC${AC_VERSION})
set (bundleIdentifier ${reversedDomain}.workspace-panel-ac${AC_VERSION})
set (bundleVersion ${AC_VERSION}.0.0.${devkitGSBuildNum})
configure_file (palette/resources/Info.plist.in ${resources}/Info.plist @ONLY)

set (localizedTexts ${resources}/bundle/English.lproj/Localizable.strings)
add_custom_command (
    OUTPUT ${localizedTexts}
    DEPENDS ${resourceSources}
    COMMAND ${compileResources}
    VERBATIM
)
target_sources (palette PRIVATE ${localizedTexts})

if (AC_VERSION LESS 27)
    set (devkitLibrary ${AC_API_DEVKIT_DIR}/Lib/Mactel/libACAP_STAT.a)
else ()
    set (devkitLibrary ${AC_API_DEVKIT_DIR}/Lib/libACAP_STAT.a)
endif ()
file (GLOB devkitFrameworks LIST_DIRECTORIES true ${AC_API_DEVKIT_DIR}/Frameworks/*.framework ${AC_API_DEVKIT_DIR}/Frameworks/*.dylib)

# Archicad has loaded the DevKit's frameworks already, so the bundle names only those it uses and no folder to find them in.
set_target_properties (palette PROPERTIES
    BUNDLE TRUE
    PREFIX ""
    MACOSX_BUNDLE_INFO_PLIST ${resources}/Info.plist
    LIBRARY_OUTPUT_DIRECTORY ${CMAKE_BINARY_DIR}/out
    SKIP_BUILD_RPATH TRUE
    LINK_DEPENDS ${localizedTexts}
)
target_compile_definitions (palette PRIVATE macintosh=1)
target_compile_options (palette PRIVATE -fvisibility=hidden)
target_link_options (palette PRIVATE -Wl,-dead_strip_dylibs)
target_link_libraries (palette PRIVATE ${devkitLibrary} ${devkitFrameworks} "-framework Cocoa")

set (contents $<TARGET_BUNDLE_CONTENT_DIR:palette>)
add_custom_command (TARGET palette POST_BUILD
    COMMAND ${CMAKE_COMMAND} -E copy_directory ${resources}/bundle ${contents}/Resources
    COMMAND ${CMAKE_COMMAND} -E copy ${AC_API_DEVKIT_DIR}/Inc/PkgInfo ${contents}/PkgInfo
    COMMAND codesign --force --sign - $<TARGET_BUNDLE_DIR:palette>
    VERBATIM
)

if (BUILD_TESTING)
    add_test (NAME bundle_test COMMAND ${Python_EXECUTABLE} ${CMAKE_CURRENT_SOURCE_DIR}/tests/bundle_test.py
        $<TARGET_BUNDLE_DIR:palette> --architectures ${CMAKE_OSX_ARCHITECTURES} --devkit ${AC_API_DEVKIT_DIR}
        --minimum-system ${CMAKE_OSX_DEPLOYMENT_TARGET})
endif ()
