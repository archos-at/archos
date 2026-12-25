#include "platform.hpp"

#include <CoreServices/CoreServices.h>

namespace workspace_panel {

void openInSystemBrowser (const std::string& address)
{
    const CFURLRef url = CFURLCreateWithBytes (kCFAllocatorDefault, reinterpret_cast<const UInt8*> (address.data ()),
        static_cast<CFIndex> (address.size ()), kCFStringEncodingUTF8, nullptr);
    if (url != nullptr) {
        LSOpenCFURLRef (url, nullptr);
        CFRelease (url);
    }
}

}
