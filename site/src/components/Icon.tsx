// Ícones do Material (os mesmos do app), embutidos no site.
const files = import.meta.glob(
  "/node_modules/@material-design-icons/svg/outlined/{account_tree,add,bar_chart,block,checklist,close,cloud,content_copy,content_paste,create_new_folder,delete,download,drive_file_move,edit,emoji_events,file_open,filter_alt,folder,grid_on,history,info,my_location,open_in_new,person,refresh,search,settings,sync,tab,track_changes,tune,upload,menu_book,school,check_box,check_box_outline_blank,arrow_back,more_vert,visibility_off,visibility,lock,computer,cloud_off,cloud_sync,cloud_done,cloud_upload,login,logout,error}.svg",
  { query: "?raw", import: "default", eager: true },
) as Record<string, string>;

const icons: Record<string, string> = {};
for (const [path, svg] of Object.entries(files)) icons[path.split("/").pop()!.replace(".svg", "")] = svg;

export default function Icon({ name, size, color, className }: { name: string; size?: number; color?: string; className?: string }) {
  return (
    <span
      className={"icon" + (className ? " " + className : "")}
      style={{ fontSize: size, color }}
      aria-hidden
      dangerouslySetInnerHTML={{ __html: icons[name] ?? "" }}
    />
  );
}

/** Logo de um site (Lichess, Chess.com, FIDE, chess-results, Google). */
export function SiteLogo({ site, size = 20 }: { site: string; size?: number }) {
  const file = { lichess: "lichess", chesscom: "chesscom", fide: "fide", otb: "fide", "chess-results": "chessresults", google: "google" }[site] ?? site;
  return <img className="site-logo" src={`/sites/${file}.png`} width={size} height={size} alt={site} />;
}

/** Os logos do Lichess e do Chess.com juntos, para o que serve aos dois sites. */
export function SiteDuo() {
  return (
    <span className="site-duo">
      <SiteLogo site="lichess" size={19} />
      <SiteLogo site="chesscom" size={19} />
    </span>
  );
}
