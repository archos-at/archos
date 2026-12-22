#include "json_object.hpp"

#include <cstdint>

namespace workspace_panel {

namespace {

const int MaxDepth = 16;

void appendUtf8 (std::string& out, std::uint32_t point)
{
    if (point < 0x80) {
        out += static_cast<char> (point);
    } else if (point < 0x800) {
        out += static_cast<char> (0xC0 | (point >> 6));
        out += static_cast<char> (0x80 | (point & 0x3F));
    } else if (point < 0x10000) {
        out += static_cast<char> (0xE0 | (point >> 12));
        out += static_cast<char> (0x80 | ((point >> 6) & 0x3F));
        out += static_cast<char> (0x80 | (point & 0x3F));
    } else {
        out += static_cast<char> (0xF0 | (point >> 18));
        out += static_cast<char> (0x80 | ((point >> 12) & 0x3F));
        out += static_cast<char> (0x80 | ((point >> 6) & 0x3F));
        out += static_cast<char> (0x80 | (point & 0x3F));
    }
}

class Parser {
public:
    explicit Parser (const std::string& source) : source (source) {}

    bool readDocument (JsonObject& object)
    {
        skipSpace ();
        if (!readObject (&object, 0)) {
            return false;
        }
        skipSpace ();
        return position == source.size ();
    }

private:
    const std::string& source;
    std::size_t position = 0;

    char peek () const { return position < source.size () ? source[position] : '\0'; }

    bool take (char expected)
    {
        if (position >= source.size () || source[position] != expected) {
            return false;
        }
        ++position;
        return true;
    }

    void skipSpace ()
    {
        while (position < source.size () && std::string (" \t\r\n").find (source[position]) != std::string::npos) {
            ++position;
        }
    }

    bool readWord (const std::string& word)
    {
        if (source.compare (position, word.size (), word) != 0) {
            return false;
        }
        position += word.size ();
        return true;
    }

    bool readHex (std::uint32_t& unit)
    {
        unit = 0;
        for (int digit = 0; digit < 4; ++digit) {
            const char c = peek ();
            const std::size_t value = std::string ("0123456789abcdef").find (c >= 'A' && c <= 'F' ? static_cast<char> (c + 32) : c);
            if (c == '\0' || value == std::string::npos) {
                return false;
            }
            unit = unit * 16 + static_cast<std::uint32_t> (value);
            ++position;
        }
        return true;
    }

    bool readUnicodeEscape (std::string& text)
    {
        std::uint32_t point = 0;
        if (!readHex (point) || (point >= 0xDC00 && point <= 0xDFFF)) {
            return false;
        }
        if (point >= 0xD800 && point <= 0xDBFF) {
            std::uint32_t low = 0;
            if (!take ('\\') || !take ('u') || !readHex (low) || low < 0xDC00 || low > 0xDFFF) {
                return false;
            }
            point = 0x10000 + ((point - 0xD800) << 10) + (low - 0xDC00);
        }
        appendUtf8 (text, point);
        return true;
    }

    bool readEscape (std::string& text)
    {
        static const std::string codes = "\"\\/bfnrt";
        static const std::string characters = "\"\\/\b\f\n\r\t";
        const char code = peek ();
        ++position;
        if (code == 'u') {
            return readUnicodeEscape (text);
        }
        const std::size_t index = code == '\0' ? std::string::npos : codes.find (code);
        if (index == std::string::npos) {
            return false;
        }
        text += characters[index];
        return true;
    }

    bool readText (std::string& text)
    {
        if (!take ('"')) {
            return false;
        }
        while (position < source.size ()) {
            const char c = source[position++];
            if (c == '"') {
                return true;
            }
            if (static_cast<unsigned char> (c) < 0x20) {
                return false;
            }
            if (c != '\\') {
                text += c;
            } else if (!readEscape (text)) {
                return false;
            }
        }
        return false;
    }

    bool readDigits ()
    {
        const std::size_t start = position;
        while (peek () >= '0' && peek () <= '9') {
            ++position;
        }
        return position > start;
    }

    bool readNumber ()
    {
        take ('-');
        if (!readDigits () || (take ('.') && !readDigits ())) {
            return false;
        }
        if (!take ('e') && !take ('E')) {
            return true;
        }
        if (!take ('+')) {
            take ('-');
        }
        return readDigits ();
    }

    bool readValue (JsonValue& value, int depth)
    {
        value.kind = JsonValue::Kind::Other;
        switch (peek ()) {
            case '"':
                value.kind = JsonValue::Kind::Text;
                return readText (value.text);
            case 't':
                value.kind = JsonValue::Kind::Bool;
                value.truth = true;
                return readWord ("true");
            case 'f':
                value.kind = JsonValue::Kind::Bool;
                return readWord ("false");
            case 'n':
                value.kind = JsonValue::Kind::Null;
                return readWord ("null");
            case '{':
                return readObject (nullptr, depth + 1);
            case '[':
                return readArray (depth + 1);
            default:
                return readNumber ();
        }
    }

    bool readArray (int depth)
    {
        if (depth > MaxDepth || !take ('[')) {
            return false;
        }
        skipSpace ();
        if (take (']')) {
            return true;
        }
        do {
            JsonValue ignored;
            skipSpace ();
            if (!readValue (ignored, depth)) {
                return false;
            }
            skipSpace ();
        } while (take (','));
        return take (']');
    }

    bool readObject (JsonObject* object, int depth)
    {
        if (depth > MaxDepth || !take ('{')) {
            return false;
        }
        skipSpace ();
        if (take ('}')) {
            return true;
        }
        do {
            std::string key;
            JsonValue value;
            skipSpace ();
            if (!readText (key)) {
                return false;
            }
            skipSpace ();
            if (!take (':')) {
                return false;
            }
            skipSpace ();
            if (!readValue (value, depth)) {
                return false;
            }
            if (object != nullptr) {
                (*object)[key] = value;
            }
            skipSpace ();
        } while (take (','));
        return take ('}');
    }
};

std::size_t utf8Length (unsigned char lead)
{
    if (lead < 0x80) {
        return 1;
    }
    if (lead >= 0xC2 && lead <= 0xDF) {
        return 2;
    }
    if (lead >= 0xE0 && lead <= 0xEF) {
        return 3;
    }
    return lead >= 0xF0 && lead <= 0xF4 ? 4 : 0;
}

bool isAllowedSecondByte (unsigned char lead, unsigned char second)
{
    switch (lead) {
        case 0xE0: return second >= 0xA0;
        case 0xED: return second <= 0x9F;
        case 0xF0: return second >= 0x90;
        case 0xF4: return second <= 0x8F;
        default: return true;
    }
}

}

bool isValidUtf8 (const std::string& text)
{
    std::size_t index = 0;
    while (index < text.size ()) {
        const unsigned char lead = static_cast<unsigned char> (text[index]);
        const std::size_t length = utf8Length (lead);
        if (length == 0 || index + length > text.size ()) {
            return false;
        }
        for (std::size_t offset = 1; offset < length; ++offset) {
            if ((static_cast<unsigned char> (text[index + offset]) & 0xC0) != 0x80) {
                return false;
            }
        }
        if (length > 1 && !isAllowedSecondByte (lead, static_cast<unsigned char> (text[index + 1]))) {
            return false;
        }
        index += length;
    }
    return true;
}

bool parseJsonObject (const std::string& source, JsonObject& object)
{
    object.clear ();
    return isValidUtf8 (source) && Parser (source).readDocument (object);
}

std::string quoteJson (const std::string& text)
{
    static const char* const digits = "0123456789abcdef";
    std::string quoted = "\"";
    for (const char c : text) {
        const unsigned char byte = static_cast<unsigned char> (c);
        if (c == '"' || c == '\\') {
            quoted += '\\';
            quoted += c;
        } else if (byte < 0x20) {
            quoted += "\\u00";
            quoted += digits[byte >> 4];
            quoted += digits[byte & 0xF];
        } else {
            quoted += c;
        }
    }
    return quoted + "\"";
}

}
