/* Processor / Memory / Internet usage next to the clock, read from the file the cpu-alert service
 * writes on every sample. Clicking one opens the list of programs to close. */
const { Clutter, Gio, GLib, St } = imports.gi;
const ByteArray = imports.byteArray;
const Main = imports.ui.main;

const STATUS_FILE = GLib.build_filenamev([GLib.get_user_cache_dir(), 'cpu-alert', 'status']);
const POPUP = GLib.build_filenamev([GLib.get_home_dir(), '.local', 'bin', 'cpu-alert-popup']);
const REFRESH_SECONDS = 2;
// The service samples every 5 s by default: older than this means it is not running
const STALE_SECONDS = 30;
// [label, position in the status file, list sort key]
const ITEMS = [['Processor', 0, 'cpu'], ['Memory', 2, 'mem'], ['Internet', 4, 'net']];

class Indicator {
    constructor() {
        this.box = new St.BoxLayout({ style_class: 'cpu-alert-bar', y_align: Clutter.ActorAlign.CENTER });
        this.labels = ITEMS.map(([name, , sort], i) => {
            if (i)
                this.box.add_child(new St.Label({ text: '|', style_class: 'cpu-alert-sep', y_align: Clutter.ActorAlign.CENTER }));
            const label = new St.Label({ text: `${name}: –`, y_align: Clutter.ActorAlign.CENTER });
            const button = new St.Button({ child: label, style_class: 'cpu-alert-item', reactive: true, track_hover: true });
            button.connect('clicked', () => this.openCandidates(sort));
            this.box.add_child(button);
            return label;
        });
        this.update();
        this.timer = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, REFRESH_SECONDS, () => {
            this.update();
            return GLib.SOURCE_CONTINUE;
        });
    }

    update() {
        const file = Gio.File.new_for_path(STATUS_FILE);
        file.load_contents_async(null, (f, result) => {
            let fields = null;
            try {
                const [, contents] = f.load_contents_finish(result);
                const modified = f.query_info('time::modified', Gio.FileQueryInfoFlags.NONE, null)
                    .get_attribute_uint64('time::modified');
                if (GLib.get_real_time() / 1e6 - modified < STALE_SECONDS)
                    fields = ByteArray.toString(contents).trim().split(/\s+/);
            } catch (e) {
                if (!e.matches(Gio.IOErrorEnum, Gio.IOErrorEnum.NOT_FOUND))
                    logError(e, 'cpu-alert');
            }
            if (!this.timer)
                return;
            ITEMS.forEach(([name, at], i) => {
                const ok = fields && /^\d+$/.test(fields[at]) && ['ok', 'warn', 'crit'].includes(fields[at + 1]);
                this.labels[i].text = `${name}: ${ok ? fields[at] + '%' : '–'}`;
                this.labels[i].style_class = `cpu-alert-${ok ? fields[at + 1] : 'stale'}`;
            });
        });
    }

    openCandidates(sort) {
        try {
            // The shell's own environment may lack DISPLAY; apps get theirs from a launch context
            const launcher = new Gio.SubprocessLauncher({ flags: Gio.SubprocessFlags.NONE });
            launcher.set_environ(global.create_app_launch_context(0, -1).get_environment());
            launcher.spawnv([POPUP, '--candidates', sort]);
        } catch (e) {
            Main.notifyError('cpu-alert', `Cannot open the programs to close: ${e.message}`);
        }
    }

    destroy() {
        GLib.source_remove(this.timer);
        this.timer = 0;
        this.box.destroy();
    }
}

let indicator = null;

function init() {}

function enable() {
    indicator = new Indicator();
    const center = Main.panel._centerBox;
    center.insert_child_above(indicator.box, Main.panel.statusArea.dateMenu.container);
}

function disable() {
    indicator.destroy();
    indicator = null;
}
