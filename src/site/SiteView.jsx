import { useMemo } from "react";
import BlockBoundary from "./BlockBoundary";
import * as blocks from "./blocks";
import { businessBlocks, pageCovers } from "./hours";
import { SiteContext } from "./SiteContext";
import SiteFrame from "./SiteFrame";
import { mainHeading, withDefaults } from "./siteUtils";

// Blocks that hold other blocks, and the settings they hold them in.
const SLOTS = { Columns: ["first", "second", "third"] };
// Every block a site may have, by its name in the data. A name that is not here is skipped.
const BLOCKS = {
  Hero: blocks.Hero,
  Heading: blocks.Heading,
  Text: blocks.Text,
  Button: blocks.Button,
  Services: blocks.Services,
  Features: blocks.Features,
  Reviews: blocks.Reviews,
  Faq: blocks.Faq,
  Contact: blocks.Contact,
  Hours: blocks.Hours,
  ServiceArea: blocks.ServiceArea,
  Team: blocks.Team,
  Credentials: blocks.Credentials,
  RequestQuote: blocks.RequestQuote,
  Columns: blocks.Columns,
  Spacer: blocks.Spacer,
  Divider: blocks.Divider,
  Image: blocks.Image,
  Gallery: blocks.Gallery,
  BeforeAfter: blocks.BeforeAfter,
  PhotoText: blocks.PhotoText,
};

// A list of blocks from a page's data, drawn in order. main: the block that is the page's
// main heading (siteUtils.mainHeading), drawn as its h1.
function Blocks({ list, main }) {
  return (Array.isArray(list) ? list : []).map((block, index) => {
    // Only a name of its own: "constructor" is on every object and is not a block.
    const Block = block && Object.hasOwn(BLOCKS, block.type) ? BLOCKS[block.type] : null;
    if (!Block) return null;
    const { id, ...props } = block.props || {};
    for (const slot of SLOTS[block.type] || []) props[slot] = <Blocks list={props[slot]} main={main} />;
    if (block === main) props.main = true;
    return (
      <BlockBoundary key={typeof id === "string" ? id : index}>
        <Block {...props} />
      </BlockBoundary>
    );
  });
}

// One page of a business's website as visitors see it, drawn from the data the API gives
// (GET /api/public/sites/<slug>). It does not load the editor.
export default function SiteView({ site, page }) {
  // covers: what the page's Hours and ServiceArea blocks show, so the Contact block does not show it again.
  const value = useMemo(
    () => ({
      site: { ...site, settings: withDefaults(site.settings, site.name) },
      editing: false,
      covers: pageCovers(businessBlocks(page.data?.content), site),
    }),
    [site, page],
  );
  return (
    <SiteContext.Provider value={value}>
      <SiteFrame current={page.slug}>
        <Blocks list={page.data?.content} main={mainHeading(page.data?.content)} />
      </SiteFrame>
    </SiteContext.Provider>
  );
}
