import { useEffect, useState, type FormEvent } from "react";
import {
  SESSION_PAD_MEASUREMENT_KEYS,
  type InspectionNote,
  type InspectionRecord,
  type SessionPadMeasurements,
} from "../../shared/models";
import {
  PAD_MEASUREMENT_ROWS,
  emptyPadMeasurementInputs,
  inputsToMeasurements,
  measurementsToInputs,
  type PadMeasurementInputs,
} from "../../shared/padMeasurements";
import { formatFailureReason, getPrettyWheelName } from "../../shared/domain";
import {
  createInspectionNote,
  fetchInspectionNotes,
  fetchSessionPadMeasurements,
  saveSessionPadMeasurements,
  updateInspectionNote,
} from "../api";

export function NotesModal({ record, shopId, onClose }: {
  record: InspectionRecord;
  shopId: string;
  onClose: () => void;
}) {
  const [notes, setNotes] = useState<InspectionNote[]>([]);
  const [newNote, setNewNote] = useState("");
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [editingText, setEditingText] = useState("");
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedMeasurements, setSavedMeasurements] = useState<SessionPadMeasurements | null>(null);
  const [measurementInputs, setMeasurementInputs] = useState<PadMeasurementInputs>(emptyPadMeasurementInputs);
  const [isLoadingMeasurements, setIsLoadingMeasurements] = useState(true);
  const [isSavingMeasurements, setIsSavingMeasurements] = useState(false);
  const [measurementError, setMeasurementError] = useState<string | null>(null);
  const [measurementStatus, setMeasurementStatus] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    setIsLoading(true);
    setError(null);
    fetchInspectionNotes(record.sessionId, shopId)
      .then(data => {
        if (!controller.signal.aborted) setNotes(data.notes);
      })
      .catch(() => {
        if (!controller.signal.aborted) setError("Unable to load customer notes.");
      })
      .finally(() => {
        if (!controller.signal.aborted) setIsLoading(false);
      });
    return () => controller.abort();
  }, [record.sessionId, shopId]);

  useEffect(() => {
    const controller = new AbortController();
    setSavedMeasurements(null);
    setMeasurementInputs(emptyPadMeasurementInputs());
    setIsLoadingMeasurements(true);
    setMeasurementError(null);
    setMeasurementStatus(null);

    fetchSessionPadMeasurements(record.sessionId, shopId, { signal: controller.signal })
      .then(data => {
        if (controller.signal.aborted) return;
        setSavedMeasurements(data.measurements);
        setMeasurementInputs(measurementsToInputs(data.measurements));
      })
      .catch(() => {
        if (!controller.signal.aborted) setMeasurementError("Unable to load brake pad measurements.");
      })
      .finally(() => {
        if (!controller.signal.aborted) setIsLoadingMeasurements(false);
      });

    return () => controller.abort();
  }, [record.sessionId, shopId]);

  const enteredMeasurements = inputsToMeasurements(measurementInputs);
  const measurementsChanged = Boolean(
    savedMeasurements &&
    enteredMeasurements &&
    SESSION_PAD_MEASUREMENT_KEYS.some(
      key => enteredMeasurements[key] !== savedMeasurements[key],
    ),
  );

  async function handleAdd(e: FormEvent) {
    e.preventDefault();
    const text = newNote.trim();
    if (!text || isSaving) return;

    setIsSaving(true);
    setError(null);
    try {
      const { note } = await createInspectionNote(record.sessionId, shopId, text);
      setNotes(current => [...current, note]);
      setNewNote("");
    } catch {
      setError("Unable to add the note. Please try again.");
    } finally {
      setIsSaving(false);
    }
  }

  async function handleEdit(e: FormEvent) {
    e.preventDefault();
    const text = editingText.trim();
    if (!editingNoteId || !text || isSaving) return;

    setIsSaving(true);
    setError(null);
    try {
      const { note } = await updateInspectionNote(
        record.sessionId,
        editingNoteId,
        shopId,
        text,
      );
      setNotes(current => current.map(item => item.noteId === note.noteId ? note : item));
      setEditingNoteId(null);
      setEditingText("");
    } catch {
      setError("Unable to save the note. Please try again.");
    } finally {
      setIsSaving(false);
    }
  }

  async function handleMeasurementSave(e: FormEvent) {
    e.preventDefault();
    if (!enteredMeasurements || !measurementsChanged || isSavingMeasurements) return;

    setIsSavingMeasurements(true);
    setMeasurementError(null);
    setMeasurementStatus(null);
    try {
      const { measurements } = await saveSessionPadMeasurements(
        record.sessionId,
        shopId,
        enteredMeasurements,
      );
      setSavedMeasurements(measurements);
      setMeasurementInputs(measurementsToInputs(measurements));
      setMeasurementStatus("Measurements saved.");
    } catch {
      setMeasurementError("Unable to save brake pad measurements. Please try again.");
    } finally {
      setIsSavingMeasurements(false);
    }
  }

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div
        className="modal-content notes-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="notes-modal-title"
        onClick={e => e.stopPropagation()}
      >
        <button className="modal-close" onClick={onClose} aria-label="Close notes">×</button>
        <div className="notes-modal-header">
          <h2 id="notes-modal-title">Notes for {record.customerVehicleId}</h2>
        </div>

        <div className="notes-modal-body">
          {record.failureReason || record.failureNotes || record.failureWheels.length > 0 ? (
            <section className="inspection-note-card">
              <div className="note-heading-row">
                <h3>Reported issue</h3>
                <span className="read-only-label">Read-only</span>
              </div>
              {record.failureReason ? (
                <p><strong>Reason:</strong> {formatFailureReason(record.failureReason)}</p>
              ) : null}
              {record.failureWheels.length > 0 ? (
                <p><strong>Wheels:</strong> {record.failureWheels.map(getPrettyWheelName).join(", ")}</p>
              ) : null}
              {record.failureNotes ? <p className="note-text">{record.failureNotes}</p> : null}
            </section>
          ) : null}

          <section className="customer-notes-section">
            <h3>Customer notes</h3>
            {isLoading ? (
              <p className="notes-empty">Loading notes…</p>
            ) : notes.length === 0 ? (
              <p className="notes-empty">No customer notes yet.</p>
            ) : (
              <div className="customer-note-list">
                {notes.map(note => (
                  <article className="customer-note-card" key={note.noteId}>
                    {editingNoteId === note.noteId ? (
                      <form onSubmit={handleEdit}>
                        <textarea
                          value={editingText}
                          onChange={e => setEditingText(e.target.value)}
                          maxLength={4_000}
                          rows={4}
                          autoFocus
                        />
                        <div className="note-actions">
                          <button type="button" className="note-button secondary" onClick={() => {
                            setEditingNoteId(null);
                            setEditingText("");
                          }}>Cancel</button>
                          <button type="submit" className="note-button primary" disabled={isSaving || !editingText.trim()}>
                            {isSaving ? "Saving…" : "Save"}
                          </button>
                        </div>
                      </form>
                    ) : (
                      <>
                        {note.source === "mobile" ? (
                          <span className="read-only-label note-source-label">Tech app</span>
                        ) : null}
                        {note.note ? <p className="note-text">{note.note}</p> : null}
                        {note.photoUrls.length > 0 ? (
                          <div className="note-photos">
                            {note.photoUrls.map((url, index) => (
                              <a key={url} href={url} target="_blank" rel="noreferrer">
                                <img
                                  src={url}
                                  alt={`Note photo ${index + 1}`}
                                  className="note-photo"
                                  loading="lazy"
                                />
                              </a>
                            ))}
                          </div>
                        ) : null}
                        <div className="note-footer">
                          <span>
                            {note.updatedAt !== note.createdAt ? "Edited " : "Added "}
                            {new Date(note.updatedAt).toLocaleString()}
                          </span>
                          <button type="button" className="note-edit-button" onClick={() => {
                            setEditingNoteId(note.noteId);
                            setEditingText(note.note);
                          }}>Edit</button>
                        </div>
                      </>
                    )}
                  </article>
                ))}
              </div>
            )}
          </section>

          <form className="add-note-form" onSubmit={handleAdd}>
            <label htmlFor={`new-note-${record.sessionId}`}>Add customer note</label>
            <textarea
              id={`new-note-${record.sessionId}`}
              value={newNote}
              onChange={e => setNewNote(e.target.value)}
              maxLength={4_000}
              rows={4}
              placeholder="Enter a note about this inspection…"
            />
            <div className="note-actions">
              <span className="note-character-count">{newNote.length}/4000</span>
              <button type="submit" className="note-button primary" disabled={isSaving || !newNote.trim()}>
                {isSaving ? "Adding…" : "Add note"}
              </button>
            </div>
          </form>

          <form className="pad-measurements-section" onSubmit={handleMeasurementSave}>
            <div className="pad-measurements-heading">
              <div>
                <h3>Brake pad measurements</h3>
                <p>Enter pad thickness in millimeters.</p>
              </div>
              <span className="measurement-unit-label">mm</span>
            </div>

            {isLoadingMeasurements ? (
              <p className="notes-empty">Loading measurements…</p>
            ) : (
              <div className="pad-measurements-grid">
                <div className="pad-measurement-grid-header" aria-hidden="true">
                  <span>Wheel</span>
                  <span>Outer</span>
                  <span>Inner</span>
                </div>
                {PAD_MEASUREMENT_ROWS.map(row => (
                  <div className="pad-measurement-row" key={row.label}>
                    <strong>{row.label}</strong>
                    {[row.outer, row.inner].map((key, index) => (
                      <label key={key}>
                        <span className="measurement-mobile-label">{index === 0 ? "Outer" : "Inner"}</span>
                        <div className="pad-measurement-input-wrap">
                          <input
                            type="number"
                            min="0"
                            step="0.1"
                            inputMode="decimal"
                            value={measurementInputs[key]}
                            onChange={event => {
                              setMeasurementInputs(current => ({ ...current, [key]: event.target.value }));
                              setMeasurementStatus(null);
                            }}
                            aria-label={`${row.label} ${index === 0 ? "outer" : "inner"} brake pad measurement in millimeters`}
                          />
                          <span>mm</span>
                        </div>
                      </label>
                    ))}
                  </div>
                ))}
              </div>
            )}

            <div className="pad-measurement-actions">
              <div aria-live="polite">
                {measurementError ? <p className="measurement-message error" role="alert">{measurementError}</p> : null}
                {measurementStatus ? <p className="measurement-message success">{measurementStatus}</p> : null}
                {!enteredMeasurements ? <p className="measurement-message error">Measurements must be zero or greater.</p> : null}
              </div>
              <button
                type="submit"
                className="note-button primary"
                disabled={isLoadingMeasurements || isSavingMeasurements || !measurementsChanged || !enteredMeasurements}
              >
                {isSavingMeasurements ? "Saving…" : "Save measurements"}
              </button>
            </div>
          </form>

          {error ? <p className="notes-error" role="alert">{error}</p> : null}
        </div>
      </div>
    </div>
  );
}
