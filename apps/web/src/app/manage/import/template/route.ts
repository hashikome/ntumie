// The CSV template Import's CSV source offers: the columns Import reads, with two example rows.
const template = [
  "collection,collection description,section,section description,url,title,tags,note",
  '"Starting a kitchen garden","What to grow first, and where.","Soil","Get the ground ready before you sow.","https://www.rhs.org.uk/soil-composts-mulches/soil-improvement","Improving garden soil","soil;planning","Start here."',
  '"Starting a kitchen garden","","","","https://www.rhs.org.uk/vegetables/easy-vegetables","Easy vegetables for beginners","sowing",""',
].join("\r\n");

export function GET() {
  return new Response(`${template}\r\n`, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": 'attachment; filename="ntumie-import-template.csv"',
      "Cache-Control": "public, max-age=3600",
    },
  });
}
