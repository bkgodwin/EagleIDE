"""Class-local, reversible score curves. Original question scores stay intact."""
import math
import statistics


def describe(assignment):
    curve = assignment.get('examCurve') or {}
    strategy = curve.get('strategy', 'none')
    if strategy in {'additive', 'target_mean'}:
        return f"{curve['shift']:+.2f} percentage points" + (f" (target mean {curve['target']:g}%)" if strategy == 'target_mean' else '')
    if strategy == 'scale_highest':
        return f"scale by {curve['factor']:.4f} (highest to 100%)"
    return 'square root' if strategy == 'square_root' else 'none'


def apply_percent(value, assignment):
    curve = (assignment or {}).get('examCurve') or {}
    strategy = curve.get('strategy', 'none')
    if strategy == 'square_root':
        value = 10 * math.sqrt(max(0, value))
    elif strategy == 'scale_highest':
        value *= curve.get('factor', 1)
    elif strategy in {'additive', 'target_mean'}:
        value += curve.get('shift', 0)
    return round(max(0, min(100, value)), 1)


def prepare(config, assignment, enrolled):
    from exam_builder import percent
    from exam_system import settings
    if not isinstance(config, dict) or set(config) - {'strategy', 'amount', 'target'}:
        raise ValueError('Choose a supported curve')
    strategy = config.get('strategy', 'none')
    if strategy not in {'none', 'additive', 'scale_highest', 'target_mean', 'square_root'}:
        raise ValueError('Choose a supported curve')
    for key, default, low, high in [('amount', 5, -100, 100), ('target', 75, 0, 100)]:
        value = config.get(key, default)
        if type(value) not in {int, float} or not math.isfinite(value) or not low <= value <= high:
            raise ValueError('Curve points must be -100 to 100; target mean must be 0 to 100')
    values = []
    for email in enrolled:
        if (assignment.get('examStudents') or {}).get(email, {}).get('removedAt'):
            continue
        attempts = [a for a in (assignment.get('examStudents') or {}).get(email, {}).get('attempts', [])
                    if a.get('status') in {'submitted', 'closed'} and not a.get('gradingPending')
                    and not a.get('gradingExcluded') and a.get('score') is not None]
        scores = [percent(a) for a in attempts]
        if scores:
            policy = settings(assignment)['attemptPolicy']
            values.append(statistics.fmean(scores) if policy == 'average' else scores[-1] if policy == 'latest' else max(scores))
    result = {'strategy': strategy}
    if strategy == 'additive':
        result['shift'] = config.get('amount', 5)
    if strategy in {'target_mean', 'scale_highest'}:
        if not values:
            raise ValueError('This curve needs at least one fully scored enrolled student')
        if strategy == 'scale_highest':
            if max(values) <= 0:
                raise ValueError('Scaling needs a highest score above zero')
            result['factor'] = 100 / max(values)
        else:
            result.update(target=config.get('target', 75), shift=config.get('target', 75) - statistics.fmean(values))
    after = [apply_percent(v, {'examCurve': result}) for v in values]
    return result, {'count': len(values), 'beforeMean': statistics.fmean(values) if values else None,
                    'afterMean': statistics.fmean(after) if after else None,
                    'note': 'Scores are capped at 0–100%. Caps can keep the final mean below the target. Target-mean and highest-score curves automatically recalculate as submissions and grades change.'}


def refresh(assignment, enrolled):
    """Recompute cohort-dependent curve parameters after saved grading changes."""
    curve = assignment.get('examCurve') or {}
    strategy = curve.get('strategy')
    if strategy not in {'target_mean', 'scale_highest'}:
        return False
    request = {'strategy': strategy}
    if strategy == 'target_mean':
        request['target'] = curve.get('target', 75)
    try:
        updated, _ = prepare(request, assignment, enrolled)
    except ValueError:
        updated = {**curve, **({'factor': 1} if strategy == 'scale_highest' else {'shift': 0})}
    if updated == curve:
        return False
    assignment['examCurve'] = updated
    assignment['curveRevision'] = assignment.get('curveRevision', 0) + 1
    return True
