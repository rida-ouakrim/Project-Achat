import React, { useState, useEffect } from 'react';
import { Check, RefreshCw, AlertCircle, FileText, CheckCircle, Eye, X, MapPin, Building2 } from 'lucide-react';
import toast from 'react-hot-toast';
import { fetchRequests, validateRequest, updateRequest } from '../api';

const MOROCCAN_CITIES = ['Agadir', 'Meknès', 'Laâyoune', 'Marrakech', 'Tanger', 'Nador', 'Dakhla'];

const getRequestCity = (req) => {
  if (!req) return '';
  if (req.city && req.city.trim()) return req.city.trim();
  if (req.requester_city && req.requester_city.trim()) return req.requester_city.trim();
  // Détection intelligente dans le nom, l'email ou l'affectation
  const text = `${req.requester_name || ''} ${req.requester || ''} ${req.assignment || ''}`.toLowerCase();
  for (const c of MOROCCAN_CITIES) {
    const slug = c.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    if (text.includes(slug) || text.includes(c.toLowerCase())) return c;
  }
  return '';
};

const renderCompanyBadge = (req) => {
  const comp = (req.company || req.requester_company || 'SEFAMAR').toUpperCase();
  const city = getRequestCity(req);

  if (comp === 'SOMABUS') {
    return (
      <span style={{
        backgroundColor: '#fef3c7',
        color: '#b45309',
        border: '1px solid #fde68a',
        padding: '3px 8px',
        borderRadius: '6px',
        fontSize: '0.75rem',
        fontWeight: 700,
        display: 'inline-flex',
        alignItems: 'center',
        gap: '4px'
      }}>
        SOMABUS
      </span>
    );
  }

  if (comp === 'CKD') {
    return (
      <span style={{
        backgroundColor: '#dcfce7',
        color: '#15803d',
        border: '1px solid #bbf7d0',
        padding: '3px 8px',
        borderRadius: '6px',
        fontSize: '0.75rem',
        fontWeight: 700,
        display: 'inline-flex',
        alignItems: 'center',
        gap: '4px'
      }}>
        CKD
      </span>
    );
  }

  if (comp === 'SUCCURSALE') {
    return (
      <span style={{
        backgroundColor: '#ccfbf1',
        color: '#0f766e',
        border: '1px solid #99f6e4',
        padding: '3px 9px',
        borderRadius: '6px',
        fontSize: '0.75rem',
        fontWeight: 700,
        display: 'inline-flex',
        alignItems: 'center',
        gap: '4px',
        boxShadow: '0 1px 2px rgba(15, 118, 110, 0.08)'
      }}>
        <MapPin size={13} />
        {city ? `Succursale - ${city}` : 'Succursale'}
      </span>
    );
  }

  return (
    <span style={{
      backgroundColor: '#e0f2fe',
      color: '#0369a1',
      border: '1px solid #bae6fd',
      padding: '3px 8px',
      borderRadius: '6px',
      fontSize: '0.75rem',
      fontWeight: 700,
      display: 'inline-flex',
      alignItems: 'center',
      gap: '4px'
    }}>
      SEFAMAR
    </span>
  );
};

const getMediaUrl = (path) => {
  if (!path) return '';
  if (path.startsWith('http')) return path;
  const backendBase = window.location.hostname === 'localhost'
    ? 'http://localhost:8000'
    : '';
  return backendBase + path;
};

const ValidationDashboard = () => {
  const [pendingRequests, setPendingRequests] = useState([]);
  const [historyRequests, setHistoryRequests] = useState([]);
  const [activeTab, setActiveTab] = useState('pending'); // 'pending' or 'history'
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [validatingId, setValidatingId] = useState(null);
  const [refusingId, setRefusingId] = useState(null);

  // States for request details modal
  const [isDetailsModalOpen, setIsDetailsModalOpen] = useState(false);
  const [detailsRequest, setDetailsRequest] = useState(null);

  // States for refusal modal
  const [isRefusalModalOpen, setIsRefusalModalOpen] = useState(false);
  const [refusalReason, setRefusalReason] = useState('');
  const [selectedRequestId, setSelectedRequestId] = useState(null);

  const userId = localStorage.getItem('userId');
  const userName = localStorage.getItem('userName');
  const userRole = localStorage.getItem('userRole');
  const userCompany = (localStorage.getItem('userCompany') || 'SEFAMAR').toUpperCase();
  const userCity = (localStorage.getItem('userCity') || '').trim();
  const isSuperUser = ['rouakrim@sefamar.ma', 'man@sefamar.ma'].includes((userName || '').toLowerCase()) || userRole === 'admin';
  const [companyFilter, setCompanyFilter] = useState('Tous');
  const [cityFilter, setCityFilter] = useState('Tous');

  const getValidationDelay = (dateStr) => {
    if (!dateStr) return null;
    let createdDate;
    if (dateStr.includes('-')) {
      const parts = dateStr.split('-');
      if (parts.length === 3) {
        createdDate = new Date(parseInt(parts[0]), parseInt(parts[1]) - 1, parseInt(parts[2]));
      }
    }
    if (!createdDate || isNaN(createdDate.getTime())) {
      createdDate = new Date(dateStr);
    }
    if (isNaN(createdDate.getTime())) return null;

    const today = new Date();
    createdDate.setHours(0, 0, 0, 0);
    today.setHours(0, 0, 0, 0);

    const diffTime = today.getTime() - createdDate.getTime();
    const diffDays = Math.round(diffTime / (1000 * 60 * 60 * 24));
    return diffDays >= 0 ? diffDays : 0;
  };

  const loadRequests = async () => {
    setLoading(true);
    try {
      const response = await fetchRequests();
      const allRequests = response.data || [];

      // Filtrer pour n'afficher que les demandes en attente de validation (exclure comptabilité qui valide sur papier)
      const currentUserId = parseInt(userId);

      const pendingValidation = allRequests.filter(req => {
        const reqName = (req.requester_name || '').toLowerCase();
        const isAccounting = reqName === 'comptabilite@sefamar.ma' || reqName.includes('compta');
        if (req.is_validated || req.status !== 'En attente' || isAccounting) return false;

        // La société effective du demandeur est prioritaire
        const reqCompany = (req.requester_company || req.company || 'SEFAMAR').toUpperCase();

        // 1. Si ce validateur est explicitement assigné au demandeur (par ID) :
        // Le validateur attitré DOIT TOUJOURS voir la demande !
        const rawAssigned = req.assigned_validator_ids || (req.assigned_validator_id ? [req.assigned_validator_id] : []);
        const assignedIds = rawAssigned.map(id => parseInt(id)).filter(id => !isNaN(id));

        if (assignedIds.length > 0) {
          return assignedIds.includes(currentUserId) || isSuperUser;
        }

        // 2. Si aucun validateur spécifique : validation générale par entreprise
        if (!isSuperUser && reqCompany !== userCompany) {
          return false;
        }

        // 3. Si Succursale : le validateur d'une succursale ne voit que les demandes de sa propre ville
        if (!isSuperUser && reqCompany === 'SUCCURSALE') {
          const reqCity = getRequestCity(req).toUpperCase();
          if (userCity && reqCity && reqCity !== userCity.toUpperCase()) {
            return false;
          }
        }

        // Si super-utilisateur avec filtre entreprise actif
        if (isSuperUser && companyFilter !== 'Tous' && reqCompany !== companyFilter) {
          return false;
        }

        // Si super-utilisateur avec filtre ville actif
        if (isSuperUser && companyFilter === 'SUCCURSALE' && cityFilter !== 'Tous') {
          const reqCity = getRequestCity(req).toUpperCase();
          if (reqCity !== cityFilter.toUpperCase()) {
            return false;
          }
        }

        return true;
      });
      setPendingRequests(pendingValidation);

      // Filtrer pour afficher l'historique des validations par ce validateur
      const historyValidation = allRequests.filter(req => {
        if (!req.is_validated) return false;
        const reqCompany = (req.requester_company || req.company || 'SEFAMAR').toUpperCase();
        if (!isSuperUser && reqCompany !== userCompany) return false;
        if (!isSuperUser && reqCompany === 'SUCCURSALE') {
          const reqCity = getRequestCity(req).toUpperCase();
          if (userCity && reqCity && reqCity !== userCity.toUpperCase()) return false;
        }
        if (isSuperUser && companyFilter !== 'Tous' && reqCompany !== companyFilter) return false;
        if (isSuperUser && companyFilter === 'SUCCURSALE' && cityFilter !== 'Tous') {
          const reqCity = getRequestCity(req).toUpperCase();
          if (reqCity !== cityFilter.toUpperCase()) return false;
        }
        return isSuperUser || req.validated_by === currentUserId || req.validated_by_username === userName || req.validated_by_name === userName;
      });
      setHistoryRequests(historyValidation);
    } catch (err) {
      console.error(err);
      setError("Impossible de charger les demandes.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadRequests();
  }, [companyFilter, cityFilter]);

  const handleValidate = async (id) => {
    setValidatingId(id);
    try {
      await validateRequest(id, userId);
      toast.success("Demande validée avec succès !");
      // Recharger la liste
      await loadRequests();
    } catch (err) {
      console.error(err);
      toast.error("Échec de la validation de la demande.");
    } finally {
      setValidatingId(null);
    }
  };

  const handleRefuse = async (e) => {
    e.preventDefault();
    if (!refusalReason.trim() || !selectedRequestId) return;
    setRefusingId(selectedRequestId);
    try {
      await updateRequest(selectedRequestId, {
        status: 'Refusé',
        refusal_reason: refusalReason.trim()
      });
      toast.success("Demande refusée avec succès !");
      setIsRefusalModalOpen(false);
      setRefusalReason('');
      setSelectedRequestId(null);
      await loadRequests();
    } catch (err) {
      console.error(err);
      toast.error("Échec du refus de la demande.");
    } finally {
      setRefusingId(null);
    }
  };

  return (
    <div>
      <div className="flex justify-between items-center mb-6">
        <div>
          <h2>Validation des Demandes</h2>
          <p className="text-sm text-muted">Valider les demandes formulées par les demandeurs pour autoriser l'achat par l'équipe achats.</p>
        </div>
        <button className="btn btn-outline" onClick={loadRequests} title="Actualiser" disabled={loading}>
          <RefreshCw size={16} className={loading ? 'animate-spin' : ''} />
          Actualiser
        </button>
      </div>

      {error && (
        <div style={{
          backgroundColor: '#fee2e2', color: '#b91c1c', padding: '1rem',
          borderRadius: 'var(--radius-md)', marginBottom: '1.5rem', fontSize: '0.875rem'
        }}>
          {error}
        </div>
      )}

      {/* Tabs System */}
      <div style={{
        display: 'flex',
        gap: '0.5rem',
        borderBottom: '1px solid var(--color-border)',
        marginBottom: '1.5rem',
        paddingBottom: '2px'
      }}>
        <button
          onClick={() => setActiveTab('pending')}
          style={{
            background: 'none',
            border: 'none',
            borderBottom: activeTab === 'pending' ? '3px solid var(--color-warning)' : '3px solid transparent',
            color: activeTab === 'pending' ? 'var(--color-warning)' : 'var(--color-text-muted)',
            fontWeight: 700,
            padding: '0.75rem 1.25rem',
            cursor: 'pointer',
            fontSize: '0.875rem',
            transition: 'var(--transition)',
            display: 'flex',
            alignItems: 'center',
            gap: '0.5rem'
          }}
        >
          <span>📥 À valider</span>
          <span style={{
            backgroundColor: activeTab === 'pending' ? 'var(--color-warning)' : 'var(--color-border)',
            color: activeTab === 'pending' ? '#fff' : 'var(--color-text-muted)',
            fontSize: '0.75rem',
            padding: '0.1rem 0.5rem',
            borderRadius: 'var(--radius-full)',
            fontWeight: 700
          }}>
            {pendingRequests.length}
          </span>
        </button>
        <button
          onClick={() => setActiveTab('history')}
          style={{
            background: 'none',
            border: 'none',
            borderBottom: activeTab === 'history' ? '3px solid var(--color-success)' : '3px solid transparent',
            color: activeTab === 'history' ? 'var(--color-success)' : 'var(--color-text-muted)',
            fontWeight: 700,
            padding: '0.75rem 1.25rem',
            cursor: 'pointer',
            fontSize: '0.875rem',
            transition: 'var(--transition)',
            display: 'flex',
            alignItems: 'center',
            gap: '0.5rem'
          }}
        >
          <span>📜 Historique des validations</span>
          <span style={{
            backgroundColor: activeTab === 'history' ? 'var(--color-success)' : 'var(--color-border)',
            color: activeTab === 'history' ? '#fff' : 'var(--color-text-muted)',
            fontSize: '0.75rem',
            padding: '0.1rem 0.5rem',
            borderRadius: 'var(--radius-full)',
            fontWeight: 700
          }}>
            {historyRequests.length}
          </span>
        </button>
      </div>

      {activeTab === 'pending' ? (
        <div className="card accent-warning">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem', marginBottom: '1rem' }}>
            <h3 style={{ margin: 0 }}>Demandes en attente de validation</h3>
            {isSuperUser && (
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                  <span style={{ fontSize: '0.85rem', fontWeight: 600, color: '#475569' }}>Société :</span>
                  <select
                    className="form-input"
                    value={companyFilter}
                    onChange={(e) => {
                      setCompanyFilter(e.target.value);
                      if (e.target.value !== 'SUCCURSALE') setCityFilter('Tous');
                    }}
                    style={{ padding: '0.35rem 0.75rem', fontSize: '0.85rem', width: 'auto' }}
                  >
                    <option value="Tous">Toutes les Sociétés</option>
                    <option value="SEFAMAR">SEFAMAR</option>
                    <option value="SOMABUS">SOMABUS</option>
                    <option value="CKD">CKD</option>
                    <option value="SUCCURSALE">Succursales (Villes)</option>
                  </select>
                </div>

                {companyFilter === 'SUCCURSALE' && (
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                    <span style={{ fontSize: '0.85rem', fontWeight: 600, color: '#0f766e', display: 'flex', alignItems: 'center', gap: '0.2rem' }}>
                      <MapPin size={13} />
                      Ville :
                    </span>
                    <select
                      className="form-input"
                      value={cityFilter}
                      onChange={(e) => setCityFilter(e.target.value)}
                      style={{ padding: '0.35rem 0.75rem', fontSize: '0.85rem', width: 'auto', borderColor: '#99f6e4', backgroundColor: '#f0fdfa' }}
                    >
                      <option value="Tous">Toutes les Villes</option>
                      {MOROCCAN_CITIES.map(c => (
                        <option key={c} value={c}>{c}</option>
                      ))}
                    </select>
                  </div>
                )}
              </div>
            )}
          </div>

          {loading ? (
            <p style={{ textAlign: 'center', padding: '4rem', color: 'var(--color-text-muted)' }}>Chargement des demandes...</p>
          ) : (
            <div className="table-container mt-4">
              <table className="table">
                <thead>
                  <tr>
                    <th>N° Commande</th>
                    <th>Entreprise</th>
                    <th>Date</th>
                    <th>Demandeur</th>
                    <th>Articles</th>
                    <th>Affectation</th>
                    <th>Statut</th>
                    <th style={{ textAlign: 'center' }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {pendingRequests.map(req => {
                    const reqComp = (req.company || req.requester_company || '').toUpperCase();
                    const reqCity = getRequestCity(req);
                    return (
                    <tr key={req.id}>
                      <td style={{ fontWeight: 500 }}>
                        <div>{req.order_number}</div>
                        {req.request_pdf && (
                          <a
                            href={getMediaUrl(req.request_pdf)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="flex items-center gap-1 mt-1 text-xs text-blue-600 hover:underline"
                            style={{ color: '#2563eb', display: 'inline-flex', alignItems: 'center', gap: '0.25rem', marginTop: '0.25rem' }}
                          >
                            <FileText size={12} />
                            <span>Dossier PDF</span>
                          </a>
                        )}
                      </td>
                      <td style={{ whiteSpace: 'nowrap' }}>
                        {renderCompanyBadge(req)}
                      </td>
                      <td style={{ fontSize: '0.8125rem', whiteSpace: 'nowrap' }}>
                        <div style={{ fontWeight: 500 }}>
                          {req.date_created ? (() => {
                            const parts = req.date_created.split('-');
                            return parts.length === 3 ? `${parts[2]}/${parts[1]}/${parts[0]}` : req.date_created;
                          })() : '-'}
                        </div>
                        {(() => {
                          const delay = getValidationDelay(req.date_created);
                          if (delay === null) return null;
                          const delayText = delay === 0 ? "Aujourd'hui" : delay === 1 ? "Hier" : `Envoyée il y a ${delay} jours`;
                          const isDelayed = delay >= 2;
                          return (
                            <div style={{
                              fontSize: '0.72rem',
                              color: isDelayed ? '#ef4444' : '#64748b',
                              fontWeight: isDelayed ? 600 : 400,
                              display: 'flex',
                              alignItems: 'center',
                              gap: '0.15rem',
                              marginTop: '0.25rem'
                            }}>
                              {isDelayed && <span style={{ fontSize: '0.8rem' }}>⚠️</span>}
                              <span>{delayText}</span>
                            </div>
                          );
                        })()}
                      </td>
                      <td style={{ fontSize: '0.8125rem' }}>
                        <div style={{ fontWeight: 600 }}>{req.requester_name}</div>
                        {reqComp === 'SUCCURSALE' && reqCity && (
                          <div style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '3px',
                            marginTop: '3px',
                            fontSize: '0.73rem',
                            fontWeight: 700,
                            color: '#0f766e',
                            backgroundColor: '#ccfbf1',
                            padding: '1px 6px',
                            borderRadius: '4px'
                          }}>
                            <MapPin size={11} />
                            <span>Ville : {reqCity}</span>
                          </div>
                        )}
                      </td>
                      <td>
                        <ul style={{ margin: 0, paddingLeft: '1rem', fontSize: '0.875rem' }}>
                          {req.items && req.items.map((it, idx) => (
                            <li key={idx}><strong>{it.qty}x</strong> {it.product}</li>
                          ))}
                        </ul>
                      </td>
                      <td style={{ maxWidth: '180px', wordBreak: 'break-all' }}>{req.assignment || '-'}</td>
                      <td>
                        <span className="badge badge-pending">
                          Non validé
                        </span>
                      </td>
                      <td style={{ textAlign: 'center' }}>
                        <div className="flex gap-2 justify-center">
                          <button
                            className="btn btn-outline"
                            style={{ padding: '0.4rem 0.6rem' }}
                            onClick={() => {
                              setDetailsRequest(req);
                              setIsDetailsModalOpen(true);
                            }}
                            title="Voir les détails"
                          >
                            <Eye size={14} />
                          </button>
                          <button
                            className="btn btn-outline"
                            style={{
                              color: '#ef4444',
                              borderColor: '#fee2e2',
                              backgroundColor: '#fff5f5',
                              padding: '0.4rem 0.8rem',
                              fontSize: '0.8125rem',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '0.25rem'
                            }}
                            onClick={() => {
                              setSelectedRequestId(req.id);
                              setIsRefusalModalOpen(true);
                            }}
                            disabled={validatingId !== null || refusingId !== null}
                          >
                            <X size={14} />
                            Refuser
                          </button>
                          <button
                            className="btn btn-primary"
                            style={{
                              backgroundColor: 'var(--color-success)',
                              borderColor: 'var(--color-success)',
                              padding: '0.4rem 0.8rem',
                              fontSize: '0.8125rem',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '0.25rem'
                            }}
                            onClick={() => handleValidate(req.id)}
                            disabled={validatingId !== null || refusingId !== null}
                          >
                            <Check size={14} />
                            {validatingId === req.id ? 'Validation...' : 'Valider'}
                          </button>
                        </div>
                      </td>
                    </tr>
                    );
                  })}
                  {pendingRequests.length === 0 && (
                    <tr>
                      <td colSpan="7" style={{ textAlign: 'center', padding: '4rem' }}>
                        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.5rem', color: 'var(--color-text-muted)' }}>
                          <CheckCircle size={36} style={{ color: 'var(--color-success)' }} />
                          <span style={{ fontWeight: 500 }}>Félicitations ! Toutes les demandes ont été validées.</span>
                        </div>
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : (
        <div className="card accent-success">
          <h3>Historique de vos validations</h3>

          {loading ? (
            <p style={{ textAlign: 'center', padding: '4rem', color: 'var(--color-text-muted)' }}>Chargement de l'historique...</p>
          ) : (
            <div className="table-container mt-4">
              <table className="table">
                <thead>
                  <tr>
                    <th>N° Commande</th>
                    <th>Entreprise</th>
                    <th>Date demande</th>
                    <th>Demandeur</th>
                    <th>Articles</th>
                    <th>Affectation</th>
                    <th>Statut Achat</th>
                    <th style={{ textAlign: 'center' }}>Détails</th>
                  </tr>
                </thead>
                <tbody>
                  {historyRequests.map(req => {
                    const reqComp = (req.company || req.requester_company || '').toUpperCase();
                    const reqCity = getRequestCity(req);
                    return (
                    <tr key={req.id}>
                      <td style={{ fontWeight: 500 }}>
                        <div>{req.order_number}</div>
                        {req.request_pdf && (
                          <a
                            href={getMediaUrl(req.request_pdf)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="flex items-center gap-1 mt-1 text-xs text-blue-600 hover:underline"
                            style={{ color: '#2563eb', display: 'inline-flex', alignItems: 'center', gap: '0.25rem', marginTop: '0.25rem' }}
                          >
                            <FileText size={12} />
                            <span>Dossier PDF</span>
                          </a>
                        )}
                      </td>
                      <td style={{ whiteSpace: 'nowrap' }}>
                        {renderCompanyBadge(req)}
                      </td>
                      <td style={{ fontSize: '0.8125rem', whiteSpace: 'nowrap' }}>
                        <div style={{ fontWeight: 500 }}>
                          {req.date_created ? (() => {
                            const parts = req.date_created.split('-');
                            return parts.length === 3 ? `${parts[2]}/${parts[1]}/${parts[0]}` : req.date_created;
                          })() : '-'}
                        </div>
                      </td>
                      <td style={{ fontSize: '0.8125rem' }}>
                        <div style={{ fontWeight: 600 }}>{req.requester_name}</div>
                        {reqComp === 'SUCCURSALE' && reqCity && (
                          <div style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '3px',
                            marginTop: '3px',
                            fontSize: '0.73rem',
                            fontWeight: 700,
                            color: '#0f766e',
                            backgroundColor: '#ccfbf1',
                            padding: '1px 6px',
                            borderRadius: '4px'
                          }}>
                            <MapPin size={11} />
                            <span>Ville : {reqCity}</span>
                          </div>
                        )}
                      </td>
                      <td>
                        <ul style={{ margin: 0, paddingLeft: '1rem', fontSize: '0.875rem' }}>
                          {req.items && req.items.map((it, idx) => (
                            <li key={idx}><strong>{it.qty}x</strong> {it.product}</li>
                          ))}
                        </ul>
                      </td>
                      <td style={{ maxWidth: '180px', wordBreak: 'break-all' }}>{req.assignment || '-'}</td>
                      <td>
                        <span className={`badge badge-${req.status === 'En attente' ? 'approved' :
                            req.status === 'Commandé' ? 'ordered' :
                              req.status === 'Reçu' ? 'received' : 'rejected'
                          }`}>
                          {req.status === 'En attente' ? 'Validé' : req.status}
                        </span>
                      </td>
                      <td style={{ textAlign: 'center' }}>
                        <button
                          className="btn btn-outline"
                          style={{ padding: '0.4rem 0.6rem' }}
                          onClick={() => {
                            setDetailsRequest(req);
                            setIsDetailsModalOpen(true);
                          }}
                          title="Voir les détails"
                        >
                          <Eye size={14} />
                        </button>
                      </td>
                    </tr>
                    );
                  })}
                  {historyRequests.length === 0 && (
                    <tr>
                      <td colSpan="7" style={{ textAlign: 'center', padding: '4rem', color: 'var(--color-text-muted)' }}>
                        Aucune demande validée pour le moment.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Modal - Détails de la demande */}
      {isDetailsModalOpen && detailsRequest && (
        <div className="modal-overlay">
          <div className="modal-content" style={{ maxWidth: '600px' }}>
            <div className="modal-header">
              <h3>Détails de la Demande ({detailsRequest.order_number})</h3>
              <button className="btn btn-outline" onClick={() => setIsDetailsModalOpen(false)} style={{ padding: '0.25rem' }}>
                <X size={16} />
              </button>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem', marginTop: '1rem' }}>
              <div className="grid grid-cols-2" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
                <div>
                  <p className="text-xs text-muted">Demandeur</p>
                  <p style={{ fontWeight: 600 }}>{detailsRequest.requester_name}</p>
                </div>
                <div>
                  <p className="text-xs text-muted">Entreprise / Succursale</p>
                  <div style={{ marginTop: '0.25rem' }}>
                    {renderCompanyBadge(detailsRequest)}
                  </div>
                </div>
                <div>
                  <p className="text-xs text-muted">Affectation</p>
                  <p style={{ fontWeight: 600, wordBreak: 'break-all' }}>{detailsRequest.assignment || '-'}</p>
                </div>
                <div>
                  <p className="text-xs text-muted">Date de Création</p>
                  <p style={{ fontWeight: 600 }}>{detailsRequest.date_created}</p>
                </div>
                <div>
                  <p className="text-xs text-muted">Validation</p>
                  <div style={{ marginTop: '0.25rem' }}>
                    {detailsRequest.is_validated ? (
                      <span className="badge" style={{
                        backgroundColor: '#dcfce7',
                        color: '#15803d',
                        border: '1px solid #bbf7d0',
                        padding: '0.25rem 0.5rem',
                        borderRadius: 'var(--radius-sm)',
                        fontSize: '0.75rem',
                        fontWeight: 600
                      }}>
                        Validé ({detailsRequest.validated_by_name === 'man@sefamar.ma' ? 'Mme EL MANSOURI' : detailsRequest.validated_by_name === 'chadi@sefamar.ma' ? 'Chadi' : detailsRequest.validated_by_name === 'obelkadi.man@sefamar.ma' ? 'O. BELKADI (Commercial)' : detailsRequest.validated_by_name === 'g.benelhassane@sefamar.ma' ? 'Mme BENELHASSANE' : detailsRequest.validated_by_name})
                      </span>
                    ) : (
                      <span className="badge badge-pending">
                        Non validé
                      </span>
                    )}
                  </div>
                </div>
                <div>
                  <p className="text-xs text-muted">Statut Achat</p>
                  <div style={{ marginTop: '0.25rem' }}>
                    <span className={`badge badge-${detailsRequest.status === 'En attente' ? 'pending' :
                        detailsRequest.status === 'Approuvé' ? 'approved' :
                          detailsRequest.status === 'Commandé' ? 'ordered' :
                            detailsRequest.status === 'Reçu' ? 'received' : 'rejected'
                      }`}>
                      {detailsRequest.status}
                    </span>
                  </div>
                </div>
              </div>

              {detailsRequest.request_pdf && (
                <div style={{ backgroundColor: 'var(--color-bg)', padding: '0.75rem', borderRadius: 'var(--radius-md)', border: '1px solid var(--color-border)' }}>
                  <p className="text-xs text-muted mb-1">Document de Demande Joint</p>
                  <a
                    href={getMediaUrl(detailsRequest.request_pdf)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center gap-2"
                    style={{ color: '#2563eb', fontWeight: 600, display: 'inline-flex', alignItems: 'center' }}
                  >
                    <FileText size={16} />
                    <span>Visualiser la demande PDF / Image</span>
                  </a>
                </div>
              )}

              <div>
                <p className="text-xs text-muted mb-2">Articles demandés</p>
                <div className="table-container">
                  <table className="table" style={{ fontSize: '0.875rem' }}>
                    <thead>
                      <tr>
                        <th>Article</th>
                        <th style={{ textAlign: 'center' }}>Quantité</th>
                      </tr>
                    </thead>
                    <tbody>
                      {detailsRequest.items && detailsRequest.items.map((it, idx) => (
                        <tr key={idx}>
                          <td style={{ fontWeight: 500 }}>{it.product}</td>
                          <td style={{ textAlign: 'center' }}>{it.qty}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {detailsRequest.observation && (
                <div>
                  <p className="text-xs text-muted mb-1">Observation</p>
                  <div style={{
                    backgroundColor: 'var(--color-bg)',
                    padding: '1rem',
                    borderRadius: 'var(--radius-md)',
                    border: '1px solid var(--color-border)',
                    maxHeight: '200px',
                    overflowY: 'auto',
                    fontSize: '0.875rem',
                    whiteSpace: 'pre-wrap',
                    wordBreak: 'break-all'
                  }}>
                    {detailsRequest.observation}
                  </div>
                </div>
              )}
            </div>
            <div className="flex justify-end mt-6">
              <button className="btn btn-outline" onClick={() => setIsDetailsModalOpen(false)}>Fermer</button>
            </div>
          </div>
        </div>
      )}

      {/* Modal - Motif de Refus */}
      {isRefusalModalOpen && (
        <div className="modal-overlay">
          <div className="modal-content" style={{ maxWidth: '450px' }}>
            <div className="modal-header">
              <h3 style={{ color: '#b91c1c' }}>Motif de Refus</h3>
              <button
                className="btn btn-outline"
                onClick={() => {
                  setIsRefusalModalOpen(false);
                  setRefusalReason('');
                  setSelectedRequestId(null);
                }}
                style={{ padding: '0.25rem', border: 'none' }}
              >
                <X size={16} />
              </button>
            </div>
            <form onSubmit={handleRefuse} style={{ marginTop: '1rem' }}>
              <p style={{ fontSize: '0.875rem', color: 'var(--color-text-muted)', marginBottom: '1rem' }}>
                Veuillez indiquer la raison pour laquelle vous refusez cette demande d'achat. Un message sera envoyé au demandeur.
              </p>

              <div className="form-group">
                <label className="form-label" style={{ fontSize: '0.875rem', fontWeight: 600 }}>Raison du refus</label>
                <textarea
                  className="form-input"
                  style={{ minHeight: '100px', resize: 'vertical', padding: '0.5rem', width: '100%', borderRadius: 'var(--radius-md)', border: '1px solid var(--color-border)' }}
                  placeholder="Ex: Spécifications incorrectes, budget dépassé..."
                  value={refusalReason}
                  onChange={(e) => setRefusalReason(e.target.value)}
                  required
                  autoFocus
                />
              </div>

              <div className="flex justify-end gap-3 mt-6">
                <button
                  type="button"
                  className="btn btn-outline"
                  onClick={() => {
                    setIsRefusalModalOpen(false);
                    setRefusalReason('');
                    setSelectedRequestId(null);
                  }}
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  className="btn"
                  style={{ backgroundColor: '#ef4444', color: '#ffffff', borderColor: '#ef4444' }}
                  disabled={refusingId !== null}
                >
                  {refusingId ? 'Refus...' : 'Confirmer le refus'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

    </div>
  );
};

export default ValidationDashboard;
