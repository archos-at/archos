#include "json_object.hpp"

#include <rapidjson/document.h>
#include <rapidjson/stringbuffer.h>
#include <rapidjson/writer.h>

namespace workspace_panel {

namespace {

const unsigned Strict = rapidjson::kParseValidateEncodingFlag | rapidjson::kParseIterativeFlag;

bool parse (const std::string& source, rapidjson::Document& document)
{
    rapidjson::StringStream stream (source.c_str ());
    return !document.ParseStream<Strict> (stream).HasParseError () && stream.Tell () == source.size ();
}

JsonValue valueOf (const rapidjson::Value& read)
{
    JsonValue value;
    if (read.IsString ()) {
        value.kind = JsonValue::Kind::Text;
        value.text.assign (read.GetString (), read.GetStringLength ());
    } else {
        value.kind = read.IsNull () ? JsonValue::Kind::Null : read.IsBool () ? JsonValue::Kind::Bool : JsonValue::Kind::Other;
        value.truth = read.IsTrue ();
    }
    return value;
}

}

bool isValidUtf8 (const std::string& text)
{
    rapidjson::Document document;
    return parse (quoteJson (text), document);
}

bool parseJsonObject (const std::string& source, JsonObject& object)
{
    object.clear ();
    rapidjson::Document document;
    if (!parse (source, document) || !document.IsObject ()) {
        return false;
    }
    for (const auto& member : document.GetObject ()) {
        object[valueOf (member.name).text] = valueOf (member.value);
    }
    return true;
}

std::string quoteJson (const std::string& text)
{
    rapidjson::StringBuffer quoted;
    rapidjson::Writer<rapidjson::StringBuffer> (quoted).String (text.data (), static_cast<rapidjson::SizeType> (text.size ()));
    return quoted.GetString ();
}

}
