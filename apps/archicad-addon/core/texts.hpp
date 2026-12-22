#pragma once

#include <string>

namespace workspace_panel {

enum class Language { English, German };

Language languageOfArchicad (const std::string& languageCode);
std::string languageTag (Language language);

struct Texts {
    std::string loading;
    std::string unreachableTitle;
    std::string unreachableText;
    std::string badAddressTitle;
    std::string badAddressText;
    std::string retry;
    std::string connectorMissing;
    std::string connectorStopped;
    std::string connectTitle;
    std::string connectQuestion;
    std::string connectExplanation;
    std::string connectYes;
    std::string connectNo;
    std::string disconnectTitle;
    std::string disconnectQuestion;
    std::string disconnectExplanation;
    std::string disconnectYes;
    std::string disconnectNo;
};

const Texts& textsIn (Language language);

std::string fillIn (std::string text, const std::string& placeholder, const std::string& value);
std::string singleLineName (const std::string& name);

}
