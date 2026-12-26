#include "dock_place.hpp"

#include "DGDialogLayoutScheme.hpp"
#include "xercesc/dom/DOM.hpp"

#include <algorithm>
#include <cstdlib>
#include <string>
#include <vector>

namespace workspace_panel {

namespace {

/* The DevKit adds a docked palette but moves none, so the move happens in the layout's XML, the format of a saved Work
   Environment: a "vertical" DockNode lays its children out from left to right, and ratio is a size in 1/4096 pixels.
   Its reader skips palettes after split text, which a move leaves behind, so the layout is normalized before it is read.
   Outside the root node every palette has a second entry, the place where it last floated, which stays while it is docked. */
using xercesc::DOMElement;
using Text = std::u16string;

const Text Node = u"DockNode";
const Text DockedPalette = u"DockPalette";
const Text Plan = u"WorkSpace";
const Text Root = u"SizeableRootNode";
const Text Guid = u"paletteGuid";
const Text Orientation = u"orientation";
const Text Visibility = u"visibility";
const Text Ratio = u"ratio";
const long PixelUnits = 4096;
const long SmallestPlan = 300 * PixelUnits;

const XMLCh* toXml (const Text& text)
{
    return reinterpret_cast<const XMLCh*> (text.c_str ());
}

Text fromXml (const XMLCh* text)
{
    return Text (reinterpret_cast<const char16_t*> (text));
}

Text nameOf (const DOMElement* element)
{
    return fromXml (element->getTagName ());
}

Text valueOf (const DOMElement* element, const Text& name)
{
    return fromXml (element->getAttribute (toXml (name)));
}

void setValue (DOMElement* element, const Text& name, const Text& value)
{
    element->setAttribute (toXml (name), toXml (value));
}

DOMElement* asElement (xercesc::DOMNode* node)
{
    return node != nullptr && node->getNodeType () == xercesc::DOMNode::ELEMENT_NODE ? static_cast<DOMElement*> (node) : nullptr;
}

DOMElement* parentOf (const DOMElement* element)
{
    return asElement (element->getParentNode ());
}

std::vector<DOMElement*> childrenOf (const DOMElement* element)
{
    std::vector<DOMElement*> children;
    for (xercesc::DOMNode* child = element->getFirstChild (); child != nullptr; child = child->getNextSibling ()) {
        if (DOMElement* const found = asElement (child)) {
            children.push_back (found);
        }
    }
    return children;
}

void collect (DOMElement* below, const Text& name, std::vector<DOMElement*>& found)
{
    if (nameOf (below) == name) {
        found.push_back (below);
    }
    for (DOMElement* const child : childrenOf (below)) {
        collect (child, name, found);
    }
}

std::vector<DOMElement*> allBelow (DOMElement* element, const Text& name)
{
    std::vector<DOMElement*> found;
    collect (element, name, found);
    return found;
}

long sizeOf (const DOMElement* element)
{
    std::string digits;
    for (const char16_t character : valueOf (element, Ratio)) {
        digits += static_cast<char> (character);
    }
    return std::strtol (digits.c_str (), nullptr, 16);
}

void setSize (DOMElement* element, long size)
{
    const char* const digits = "0123456789abcdef";
    Text ratio;
    for (unsigned long rest = static_cast<unsigned long> (std::max (size, 0L)); rest != 0 || ratio.empty (); rest /= 16) {
        ratio.insert (ratio.begin (), static_cast<char16_t> (digits[rest % 16]));
    }
    setValue (element, Ratio, ratio);
}

DOMElement* rowItemOf (DOMElement* element)
{
    for (DOMElement* item = element; item != nullptr; item = parentOf (item)) {
        const DOMElement* const parent = parentOf (item);
        if (parent == nullptr || nameOf (parent) != Node) {
            return nullptr;
        }
        if (valueOf (parent, Orientation) == u"vertical") {
            return item;
        }
    }
    return nullptr;
}

/* A row left with one item is replaced by that item, as Archicad does when a palette leaves. */
void removePalette (DOMElement* palette, DOMElement* plan)
{
    DOMElement* const row = parentOf (palette);
    DOMElement* const planInRow = rowItemOf (plan);
    if (planInRow != nullptr && parentOf (planInRow) == row && valueOf (palette, Visibility) == u"true") {
        setSize (planInRow, sizeOf (planInRow) + sizeOf (palette));
    }
    row->removeChild (palette);
    const std::vector<DOMElement*> left = childrenOf (row);
    DOMElement* const above = parentOf (row);
    if (nameOf (row) != Node || above == nullptr || left.size () > 1) {
        return;
    }
    if (left.size () == 1) {
        setSize (left.front (), sizeOf (row));
        above->insertBefore (left.front (), row);
    }
    above->removeChild (row);
}

DOMElement* rowAround (DOMElement* plan)
{
    DOMElement* const row = plan->getOwnerDocument ()->createElement (toXml (Node));
    setValue (row, Orientation, u"vertical");
    setSize (row, sizeOf (plan));
    parentOf (plan)->replaceChild (row, plan);
    row->appendChild (plan);
    return plan;
}

DOMElement* onlyOne (DOMElement* below, const Text& name)
{
    const std::vector<DOMElement*> found = allBelow (below, name);
    return found.size () == 1 ? found.front () : nullptr;
}

bool movePalette (DOMElement* layout, const Text& guid, DockPlace side, short width)
{
    DOMElement* const root = onlyOne (layout, Root);
    DOMElement* const plan = root != nullptr ? onlyOne (root, Plan) : nullptr;
    if (plan == nullptr) {
        return false;
    }
    for (DOMElement* const palette : allBelow (root, DockedPalette)) {
        if (valueOf (palette, Guid) == guid) {
            removePalette (palette, plan);
        }
    }
    for (DOMElement* const palette : allBelow (layout, DockedPalette)) {
        if (valueOf (palette, Guid) == guid) {
            setValue (palette, Visibility, u"false");
        }
    }
    DOMElement* const beside = rowItemOf (plan) != nullptr ? rowItemOf (plan) : rowAround (plan);
    DOMElement* const palette = layout->getOwnerDocument ()->createElement (toXml (DockedPalette));
    setValue (palette, Guid, guid);
    setValue (palette, Visibility, u"true");
    setSize (palette, width * PixelUnits);
    if (sizeOf (beside) > 0) {
        setSize (beside, std::max (sizeOf (beside) - sizeOf (palette), SmallestPlan));
    }
    parentOf (beside)->insertBefore (palette, side == DockPlace::Left ? beside : beside->getNextSibling ());
    layout->normalize ();
    return true;
}

Text guidText (const GS::Guid& palette)
{
    Text text;
    for (const char character : utf8Text (palette.ToUniString ())) {
        if (character != '{' && character != '}') {
            text += static_cast<char16_t> (character);
        }
    }
    return text;
}

class LayoutDocument {
public:
    LayoutDocument ()
    {
        xercesc::DOMImplementation* const implementation = xercesc::DOMImplementation::getImplementation ();
        document = implementation != nullptr ? implementation->createDocument (nullptr, toXml (u"Layout"), nullptr) : nullptr;
    }
    ~LayoutDocument ()
    {
        if (document != nullptr) {
            document->release ();
        }
    }
    LayoutDocument (const LayoutDocument&) = delete;
    LayoutDocument& operator= (const LayoutDocument&) = delete;

    DOMElement* write (const DG::DialogLayoutScheme& scheme)
    {
        DOMElement* const root = document != nullptr ? document->getDocumentElement () : nullptr;
        if (root == nullptr || scheme.Write (root, 0) != NoError || childrenOf (root).size () != 1) {
            return nullptr;
        }
        return childrenOf (root).front ();
    }

private:
    xercesc::DOMDocument* document = nullptr;
};

std::vector<Text> guidsBelow (DOMElement* element)
{
    std::vector<Text> guids;
    if (element != nullptr) {
        for (const DOMElement* const palette : allBelow (element, DockedPalette)) {
            guids.push_back (valueOf (palette, Guid));
        }
    }
    std::sort (guids.begin (), guids.end ());
    return guids;
}

std::vector<Text> without (std::vector<Text> guids, const Text& moved)
{
    guids.erase (std::remove (guids.begin (), guids.end (), moved), guids.end ());
    return guids;
}

bool movesOnly (const DG::DialogLayoutScheme& before, const DG::DialogLayoutScheme& after, const Text& moved)
{
    LayoutDocument documentBefore;
    LayoutDocument documentAfter;
    DOMElement* const layoutBefore = documentBefore.write (before);
    DOMElement* const layoutAfter = documentAfter.write (after);
    if (layoutBefore == nullptr || layoutAfter == nullptr) {
        return false;
    }
    const std::vector<Text> docked = guidsBelow (onlyOne (layoutAfter, Root));
    return std::count (docked.begin (), docked.end (), moved) == 1 &&
           without (guidsBelow (layoutAfter), moved) == without (guidsBelow (layoutBefore), moved);
}

}

bool dockBesidePlan (const GS::Guid& palette, DockPlace side, short width)
{
    const Text guid = guidText (palette);
    DG::DialogLayoutScheme before;
    DG::DialogLayoutScheme after;
    DG::dialogLayoutSchemeManager.SaveLayout (&before);
    LayoutDocument document;
    DOMElement* const layout = document.write (before);
    if (layout == nullptr || !movePalette (layout, guid, side, width) || after.Read (layout) != NoError || !movesOnly (before, after, guid)) {
        return false;
    }
    after.SetDockState (palette, true);
    after.SetVisibility (palette, true);
    DG::dialogLayoutSchemeManager.BeginLayout (&after);
    DG::dialogLayoutSchemeManager.EndLayout ();
    return true;
}

}
