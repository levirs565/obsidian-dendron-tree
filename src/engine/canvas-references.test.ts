import { rewriteCanvasReferences, rewriteTextReferences } from "./canvas-references";

describe("canvas reference rewriting", () => {
  it("rewrites file node references using matching path forms", () => {
    const content = JSON.stringify({
      nodes: [
        { id: "1", type: "file", file: "soc.md" },
        { id: "2", type: "file", file: "zArchive/occ.cv.md" },
        { id: "3", type: "file", file: "unrelated.md" },
      ],
      edges: [],
    });

    const result = rewriteCanvasReferences(content, [
      { oldPath: "soc.md", newPath: "archive.soc.md" },
      { oldPath: "zArchive/occ.cv.md", newPath: "zArchive/work.occ.cv.md" },
    ]);

    expect(result.changed).toBe(true);
    const canvas = JSON.parse(result.content);
    expect(canvas.nodes[0].file).toBe("archive.soc.md");
    expect(canvas.nodes[1].file).toBe("zArchive/work.occ.cv.md");
    expect(canvas.nodes[2].file).toBe("unrelated.md");
  });

  it("rewrites wikilinks and embeds while preserving subpaths and aliases", () => {
    const rewritten = rewriteTextReferences(
      "![[soc#Usernames]] [[soc.md|Social note]] [[soc.details#^block]]",
      [
        { oldPath: "soc.md", newPath: "archive.soc.md" },
        { oldPath: "soc.details.md", newPath: "archive.soc.details.md" },
      ]
    );

    expect(rewritten).toBe(
      "![[archive.soc#Usernames]] [[archive.soc.md|Social note]] [[archive.soc.details#^block]]"
    );
  });

  it("rewrites markdown links and preserves titles", () => {
    const rewritten = rewriteTextReferences(
      '[social](soc.md "Social") [heading](soc#Usernames) [external](https://example.com/soc.md)',
      [{ oldPath: "soc.md", newPath: "archive.soc.md" }]
    );

    expect(rewritten).toBe(
      '[social](archive.soc.md "Social") [heading](archive.soc#Usernames) [external](https://example.com/soc.md)'
    );
  });

  it("rewrites extensionless and extension-bearing references inside canvas text and labels", () => {
    const content = JSON.stringify({
      nodes: [
        { id: "1", type: "text", text: "See [[soc.identities]] and ![[soc.canvas]]" },
        { id: "2", type: "group", label: "More [details](soc.identities.md)" },
      ],
      edges: [{ id: "e", label: "Uses [[soc.identities#Users]]" }],
    });

    const result = rewriteCanvasReferences(content, [
      { oldPath: "soc.identities.md", newPath: "archive.soc.identities.md" },
      { oldPath: "soc.canvas", newPath: "archive.soc.canvas" },
    ]);

    expect(result.changed).toBe(true);
    const canvas = JSON.parse(result.content);
    expect(canvas.nodes[0].text).toBe(
      "See [[archive.soc.identities]] and ![[archive.soc.canvas]]"
    );
    expect(canvas.nodes[1].label).toBe("More [details](archive.soc.identities.md)");
    expect(canvas.edges[0].label).toBe("Uses [[archive.soc.identities#Users]]");
  });

  it("does not rewrite local anchors or unrelated links", () => {
    const original = "[[#Local]] [[other]] [other](other.md)";
    expect(
      rewriteTextReferences(original, [{ oldPath: "soc.md", newPath: "archive.soc.md" }])
    ).toBe(original);
  });

  it("leaves invalid canvas JSON unchanged", () => {
    const content = "not json";
    expect(rewriteCanvasReferences(content, [{ oldPath: "a.md", newPath: "b.md" }])).toEqual({
      content,
      changed: false,
      rewrittenValues: 0,
    });
  });

  it("returns the exact original content when nothing changes", () => {
    const content = '{\n\t"nodes":[{"type":"text","text":"[[other]]"}]\n}';
    const result = rewriteCanvasReferences(content, [
      { oldPath: "soc.md", newPath: "archive.soc.md" },
    ]);

    expect(result.changed).toBe(false);
    expect(result.content).toBe(content);
  });
});
