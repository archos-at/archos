#include "texts.hpp"

#include <cstdint>

namespace workspace_panel {

namespace {

const std::size_t LongestName = 80;

const Texts english = {
    "{productName} is opening",
    "{productName} cannot be reached",
    "Check the internet connection of this computer. Your model in Archicad is not affected.",
    "The address of {productName} is not valid",
    "Ask whoever installed {productName} to run the installer again with the right address.",
    "Try again",
    "A part of the installation is missing. Run the {productName} installer again.",
    "The connection to {productName} stopped several times. Open the palette again to retry.",
    "Connect Archicad",
    "Are you {person}, {organization}?",
    "{productName} can then read the model open here, and change it only when you ask for it. If it belongs to a project in {productName}, {productName} uploads each changed state to that project’s files: when you open it, when you save and two minutes after your last change. You can switch that off at any time in the {productName} palette (in the {productName} menu), under “What goes into the project”. If this is not your name, do not connect.",
    "Yes, Connect",
    "Do Not Connect",
};

const Texts german = {
    "{productName} wird geöffnet",
    "{productName} ist nicht erreichbar",
    "Prüfen Sie die Internetverbindung dieses Computers. Ihr Modell in Archicad ist davon nicht betroffen.",
    "Die Adresse von {productName} ist ungültig",
    "Bitten Sie die Person, die {productName} installiert hat, das Installationsprogramm mit der richtigen Adresse erneut auszuführen.",
    "Erneut versuchen",
    "Ein Teil der Installation fehlt. Führen Sie das Installationsprogramm von {productName} erneut aus.",
    "Die Verbindung zu {productName} wurde mehrmals beendet. Öffnen Sie die Palette erneut, um es noch einmal zu versuchen.",
    "Archicad verbinden",
    "Sind Sie {person}, {organization}?",
    "{productName} kann dann das Modell lesen, das hier offen ist, und es nur auf Ihren Wunsch ändern. Gehört es zu einem Projekt in {productName}, lädt {productName} jeden geänderten Stand zu den Dateien dieses Projekts hoch: beim Öffnen, beim Sichern und zwei Minuten nach Ihrer letzten Änderung. Abschalten lässt sich das jederzeit in der Palette von {productName} (im Menü {productName}), unter „Was ins Projekt kommt“. Steht hier nicht Ihr Name, verbinden Sie nicht.",
    "Ja, verbinden",
    "Nicht verbinden",
};

Texts withProductName (Texts texts)
{
    std::string* const all[] = {
        &texts.loading, &texts.unreachableTitle, &texts.unreachableText, &texts.badAddressTitle, &texts.badAddressText,
        &texts.connectorMissing, &texts.connectorStopped, &texts.connectExplanation,
    };
    for (std::string* const text : all) {
        *text = fillIn (*text, "{productName}", PRODUCT_NAME);
    }
    return texts;
}

bool changesTextDirection (const std::string& character)
{
    return (character >= "\xE2\x80\x8B" && character <= "\xE2\x80\x8F") || (character >= "\xE2\x80\xA8" && character <= "\xE2\x80\xAE") ||
        (character >= "\xE2\x81\xA0" && character <= "\xE2\x81\xAF") || character == "\xD8\x9C" || character == "\xEF\xBB\xBF";
}

bool isControl (const std::string& character)
{
    const unsigned char first = static_cast<unsigned char> (character[0]);
    return first < 0x20 || first == 0x7F || (first == 0xC2 && static_cast<unsigned char> (character[1]) < 0xA0);
}

}

Language languageOfArchicad (const std::string& languageCode)
{
    const std::string code = " " + languageCode.substr (0, 3) + " ";
    return code.size () == 5 && std::string (GERMAN_EDITIONS).find (code) != std::string::npos ? Language::German : Language::English;
}

std::string languageTag (Language language)
{
    return language == Language::German ? "de" : "en";
}

const Texts& textsIn (Language language)
{
    static const Texts englishTexts = withProductName (english);
    static const Texts germanTexts = withProductName (german);
    return language == Language::German ? germanTexts : englishTexts;
}

std::string fillIn (std::string text, const std::string& placeholder, const std::string& value)
{
    std::size_t position = text.find (placeholder);
    while (position != std::string::npos) {
        text.replace (position, placeholder.size (), value);
        position = text.find (placeholder, position + value.size ());
    }
    return text;
}

std::string singleLineName (const std::string& name)
{
    std::string shown;
    std::size_t count = 0;
    std::size_t index = 0;
    while (index < name.size ()) {
        std::size_t next = index + 1;
        while (next < name.size () && (static_cast<unsigned char> (name[next]) & 0xC0) == 0x80) {
            ++next;
        }
        const std::string character = name.substr (index, next - index);
        index = next;
        if (changesTextDirection (character)) {
            continue;
        }
        if (++count > LongestName) {
            return shown + "\xE2\x80\xA6";
        }
        shown += isControl (character) ? " " : character;
    }
    return shown;
}

}
