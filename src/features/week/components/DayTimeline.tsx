import type { DayTimelineModel, TimelineEntryStatus } from './dayTimeline.model';
import { ENTRY_STATUS_LABEL } from './dayTimeline.model';
import { tx } from '../../../i18n/tx';

/** Narrowest bar (in % of the axis) that still shows its task name. */
const LABEL_MIN_PERCENT = 6;

const STATUS_ORDER: TimelineEntryStatus[] = ['imputed', 'pending', 'running'];

export function DayTimeline({
  timeline,
  activeGroups,
  hoveredGroup = null,
  onHoverGroup,
  onSelectGroup,
}: {
  timeline: DayTimelineModel;
  /** Groups (task and day) whose card is open: their bars stand out. */
  activeGroups?: ReadonlySet<string>;
  /** Group under the pointer (here or on its card). */
  hoveredGroup?: string | null;
  onHoverGroup?: (group: string | null) => void;
  /** Clicking a bar opens its task card. */
  onSelectGroup?: (group: string) => void;
}) {
  const statuses = new Set(timeline.entries.map((entry) => entry.status));
  const focus = hoveredGroup ?? null;
  return (
    <div className="day-timeline">
      <div className="day-timeline__legend" aria-hidden="true">
        <span>
          <i className="day-timeline__swatch day-timeline__swatch--attendance" />
          {tx('Fichado')}
        </span>
        {STATUS_ORDER.filter((status) => statuses.has(status)).map((status) => (
          <span key={status}>
            <i className={`day-timeline__swatch day-timeline__swatch--${status}`} />
            {tx(ENTRY_STATUS_LABEL[status])}
          </span>
        ))}
        {timeline.breaks.length ? (
          <span>
            <i className="day-timeline__swatch day-timeline__swatch--break" />
            {tx('Descanso')}
          </span>
        ) : null}
        {timeline.unimputedSeconds >= 60 ? (
          <span>
            <i className="day-timeline__swatch day-timeline__swatch--gap" />
            {tx('Sin parte')}
          </span>
        ) : null}
      </div>
      <div className="day-timeline__chart">
        <div
          className={`day-timeline__track ${focus ? 'day-timeline__track--focus' : ''}`}
          role="img"
          aria-label={timeline.ariaLabel}
        >
          {timeline.ticks.map((tick) => (
            <span
              key={tick.ms}
              className="day-timeline__gridline"
              style={{ left: `${tick.leftPercent}%` }}
              aria-hidden="true"
            />
          ))}
          {timeline.attendance.map((block) => (
            <span
              key={block.id}
              className={`day-timeline__attendance ${block.open ? 'day-timeline__attendance--open' : ''}`}
              style={{ left: `${block.leftPercent}%`, width: `${block.widthPercent}%` }}
              title={tx(block.title)}
            />
          ))}
          {timeline.gaps.map((gap) => (
            <span
              key={`${gap.startMs}-${gap.endMs}`}
              className="day-timeline__gap"
              style={{ left: `${gap.leftPercent}%`, width: `${gap.widthPercent}%` }}
              title={tx(gap.title)}
            />
          ))}
          {timeline.breaks.map((item) => (
            <span
              key={`break-${item.startMs}`}
              className="day-timeline__break"
              style={{ left: `${item.leftPercent}%`, width: `${item.widthPercent}%` }}
              title={tx(item.title)}
            />
          ))}
          {timeline.entries.map((entry) => {
            const active = entry.group !== null && !!activeGroups?.has(entry.group);
            const hovered = entry.group !== null && entry.group === focus;
            const classes = [
              'day-timeline__entry',
              `day-timeline__entry--${entry.status}`,
              active ? 'day-timeline__entry--active' : '',
              hovered ? 'day-timeline__entry--hovered' : '',
              focus && !hovered ? 'day-timeline__entry--dimmed' : '',
              onSelectGroup && entry.group ? 'day-timeline__entry--clickable' : '',
            ]
              .filter(Boolean)
              .join(' ');
            return (
              <span
                key={entry.id}
                className={classes}
                style={{ left: `${entry.leftPercent}%`, width: `${entry.widthPercent}%` }}
                title={tx(entry.title)}
                onMouseEnter={() => onHoverGroup?.(entry.group)}
                onMouseLeave={() => onHoverGroup?.(null)}
                onClick={() => (entry.group ? onSelectGroup?.(entry.group) : undefined)}
              >
                {entry.widthPercent >= LABEL_MIN_PERCENT ? (
                  <span className="day-timeline__entry-label">{entry.task}</span>
                ) : null}
              </span>
            );
          })}
        </div>
        <div className="day-timeline__axis" aria-hidden="true">
          {timeline.ticks.map((tick) => {
            const align =
              tick.leftPercent <= 0.1 ? 'start' : tick.leftPercent >= 99.9 ? 'end' : 'center';
            return (
              <span
                key={tick.ms}
                className={`day-timeline__tick day-timeline__tick--${align} mono`}
                style={{ left: `${tick.leftPercent}%` }}
              >
                {tx(tick.label)}
              </span>
            );
          })}
        </div>
      </div>
    </div>
  );
}
